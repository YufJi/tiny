//! Pre-compiled binary stylesheet (`.fpcssb`) support built on `float-pigment-css`.
//!
//! Matches WeChat Skyline's binary stylesheet contract so `tools/cli` can compile
//! `.wxss` once at build time and runtime hosts load it without CSS tokenization.

use float_pigment_css::StyleSheetResource;

/// One pre-compiled binary stylesheet ready to be appended to a Skyline `StyleEngine`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BincodeStyleSheetInput {
    pub path: String,
    pub bincode: Vec<u8>,
    /// `0` or `None` means global scope; positive integers match `glass-easel` `StyleScopeManager` IDs.
    pub scope_id: Option<usize>,
}

/// Result of compiling WXSS source into `float-pigment-css` bincode (`.fpcssb`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompiledBincodeStyleSheet {
    pub bincode: Vec<u8>,
    pub warnings: Vec<String>,
}

/// Compile WXSS text into `float-pigment-css` bincode (`.fpcssb`).
///
/// When `global_scope` is true, bare `:host` selectors are sanitized so they do not
/// match every node in the tree under `float-pigment-css 0.10.5`.
pub fn compile_stylesheet_bincode(
    path: &str,
    source: &str,
    global_scope: bool,
) -> CompiledBincodeStyleSheet {
    let mut resource = StyleSheetResource::new();
    let effective = if global_scope && source.contains(":host") {
        source.replace(":host", ".__tiny_non_matching_global_host__")
    } else {
        source.to_owned()
    };
    let warnings = resource
        .add_source(path, &effective)
        .into_iter()
        .map(|w| format!("{}:{}: {}", w.start_line, w.start_col, w.message.as_str()))
        .collect();
    let bincode = resource.serialize_bincode(path).unwrap_or_default();
    CompiledBincodeStyleSheet { bincode, warnings }
}

/// Validate a `.fpcssb` payload by attempting to deserialize it into a `StyleSheetResource`.
pub fn validate_stylesheet_bincode(path: &str, bincode: &[u8]) -> Result<(), String> {
    if bincode.is_empty() {
        return Err("bincode stylesheet is empty".to_owned());
    }
    let mut resource = StyleSheetResource::new();
    let warnings = resource.add_bincode(path, bincode.to_vec());
    if let Some(first) = warnings.first() {
        return Err(first.message.as_str().to_owned());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiles_and_validates_bincode_stylesheet() {
        let compiled = compile_stylesheet_bincode(
            "pages/index/index.wxss",
            ".btn { width: 200rpx; height: 80rpx; background-color: #07c160; border-radius: 16rpx; }",
            false,
        );
        assert!(compiled.warnings.is_empty(), "warnings={:?}", compiled.warnings);
        assert!(!compiled.bincode.is_empty());
        validate_stylesheet_bincode("pages/index/index.wxss", &compiled.bincode)
            .expect("valid bincode");
    }

    #[test]
    fn rejects_invalid_bincode_bytes() {
        assert!(validate_stylesheet_bincode("bad.wxss", &[]).is_err());
        assert!(validate_stylesheet_bincode("bad.wxss", &[0xff, 0xfe, 0xfd]).is_err());
    }
}
