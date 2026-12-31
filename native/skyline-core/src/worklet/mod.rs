//! UI-thread Worklet reactive value, physics animation, and mapper engine (ADR-0036 Phase 3).

pub mod physics;
pub mod runtime;
pub mod style_bridge;

pub use physics::WorkletAnimationSpec;
pub use runtime::{
    MapperId, SharedValueId, WorkletEventBinding, WorkletJsEvalFn, WorkletRuntime,
    WorkletStyleMapper,
};

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use crate::ops::SkylineViewport;
    use crate::render_op::{RenderOp, RenderOpDecoder};

    #[test]
    fn ui_thread_timing_and_spring_drive_fast_path_render_ops_without_js_thread() {
        let mut rt = WorkletRuntime::new();
        let sv_x = rt.create_shared(Value::from(0.0));
        let sv_op = rt.create_shared(Value::from(1.0));

        assert!(rt.start_animation(
            sv_x,
            WorkletAnimationSpec::Timing {
                to_value: 100.0,
                duration_ms: 200.0,
                bezier: Some([0.0, 0.0, 1.0, 1.0]),
            },
        ));
        assert!(rt.start_animation(
            sv_op,
            WorkletAnimationSpec::Spring {
                to_value: 0.2,
                damping: 12.0,
                mass: 1.0,
                stiffness: 180.0,
                velocity: 0.0,
                overshoot_clamping: false,
                rest_displacement: 0.01,
                rest_speed: 0.01,
            },
        ));

        let binding = r#"{"__tinyBinding":{"translateX":"x","opacity":"op"}}"#;
        let closure = format!(
            r#"{{"x":{{"__tinySharedId":{sv_x}}},"op":{{"__tinySharedId":{sv_op}}}}}"#
        );
        rt.register_mapper(1, 7, vec![sv_x, sv_op], 42, binding.into(), closure);

        let vp = SkylineViewport::default();
        let (_, running0) = rt.tick(0, &vp, |_, _| (100.0, 40.0));
        assert!(running0);

        // At 100ms (halfway of linear 200ms timing): translateX == 50px!
        let (batches, running_mid) = rt.tick(100_000, &vp, |_, _| (100.0, 40.0));
        assert!(running_mid);
        assert_eq!(batches.len(), 1);
        let ops = RenderOpDecoder::decode_all(&batches[0].1).expect("decode worklet ops");
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetTransform { node_id: 7, matrix } if (matrix[4] - 50.0).abs() < 1.0
        )));
        assert!(ops
            .iter()
            .any(|op| matches!(op, RenderOp::SetOpacity { node_id: 7, opacity } if *opacity < 1.0)));

        // Advance past completion (2s in 16ms VSync steps) -> spring & timing settle cleanly.
        let mut settled = false;
        for step in 1..=120u64 {
            let (_, running) = rt.tick(100_000 + step * 16_666, &vp, |_, _| (100.0, 40.0));
            if !running {
                settled = true;
                break;
            }
        }
        assert!(settled, "spring & timing should settle");
        assert!((rt.get_shared(sv_x).unwrap().as_f64().unwrap() - 100.0).abs() < 0.01);
        assert!((rt.get_shared(sv_op).unwrap().as_f64().unwrap() - 0.2).abs() < 0.02);
    }

    #[test]
    fn custom_js_evaluator_runs_arbitrary_worklet_mapper_on_ui_thread() {
        let mut rt = WorkletRuntime::new();
        let progress = rt.create_shared(Value::from(0.5));
        rt.set_js_evaluator(Some(Box::new(|_hash, _code, closure_json| {
            let v: Value = serde_json::from_str(closure_json).ok()?;
            let p = v["p"]["value"].as_f64()?;
            Some(format!(r##"{{"opacity":{},"backgroundColor":"#07c160"}}"##, p * 0.8))
        })));
        rt.register_mapper(
            1,
            9,
            vec![progress],
            999,
            "function _f(){return {opacity: p.value * 0.8};}".into(),
            format!(r#"{{"p":{{"__tinySharedId":{progress}}}}}"#),
        );

        let (batches, _) = rt.tick(16_666, &SkylineViewport::default(), |_, _| (50.0, 50.0));
        let ops = RenderOpDecoder::decode_all(&batches[0].1).expect("decode");
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetOpacity { node_id: 9, opacity } if (*opacity - 0.4).abs() < 0.01
        )));
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetBackgroundColor { node_id: 9, color } if *color == [7, 193, 96, 255]
        )));
    }

    #[test]
    fn synchronous_ui_event_worklet_updates_shared_value_on_scroll() {
        let mut rt = WorkletRuntime::new();
        let scroll_y = rt.create_shared(Value::from(0.0));
        rt.set_js_evaluator(Some(Box::new(move |_hash, _code, combined| {
            let v: Value = serde_json::from_str(combined).ok()?;
            let top = v["event"]["scrollTop"].as_f64()?;
            Some(format!(r#"{{"sharedUpdates":{{"{scroll_y}":{top}}}}}"#))
        })));
        rt.register_event_binding(WorkletEventBinding {
            page_id: 1,
            node_id: 5,
            event_name: "onscrollupdate".into(),
            worklet_hash: 77,
            as_string: "function(e){ scrollY.value = e.scrollTop; }".into(),
            closure_json: "{}".into(),
        });
        assert!(rt.dispatch_ui_event(1, 5, "onscrollupdate", r#"{"scrollTop":128.5}"#));
        assert_eq!(rt.get_shared(scroll_y).unwrap().as_f64().unwrap(), 128.5);
    }

    #[test]
    fn declarative_binding_uses_fast_path_even_when_js_evaluator_is_registered() {
        let mut rt = WorkletRuntime::new();
        let sv = rt.create_shared(Value::from(0.75));
        rt.set_js_evaluator(Some(Box::new(|_hash, _code, _closure| {
            panic!("declarative JSON binding must bypass JS evaluator")
        })));
        let binding = r#"{"__tinyBinding":{"opacity":"op"}}"#;
        let closure = format!(r#"{{"op":{{"__tinySharedId":{sv}}}}}"#);
        rt.register_mapper(1, 11, vec![sv], 0, binding.into(), closure);

        let (batches, _) = rt.tick(16_666, &SkylineViewport::default(), |_, _| (40.0, 40.0));
        let ops = RenderOpDecoder::decode_all(&batches[0].1).expect("decode");
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetOpacity { node_id: 11, opacity } if (*opacity - 0.75).abs() < 0.01
        )));
    }
}
