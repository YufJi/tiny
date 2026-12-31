//! Pre-compiled binary stylesheet (`.fpcssb`) support built on `float-pigment-css`.
//!
//! Matches WeChat Skyline's binary stylesheet contract so `tools/cli` can compile
//! `.wxss` once at build time and runtime hosts load it without CSS tokenization.

use std::borrow::Cow;

use float_pigment_css::StyleSheetResource;

/// Sanitize bare `:host` selectors in global-scope stylesheets so `float-pigment-css`
/// does not match every element in the tree.
pub(crate) fn sanitize_global_host_selector(source: &str) -> Cow<'_, str> {
    if source.contains(":host") {
        Cow::Owned(source.replace(":host", ".__tiny_non_matching_global_host__"))
    } else {
        Cow::Borrowed(source)
    }
}

/// Normalize WeChat/WebKit CSS properties that `float-pigment-css` exposes under `-wx-*`
/// (e.g. `-webkit-line-clamp` → `-wx-line-clamp`).
pub(crate) fn normalize_skyline_css(source: &str) -> Cow<'_, str> {
    if source.contains("-webkit-line-clamp") {
        Cow::Owned(source.replace("-webkit-line-clamp", "-wx-line-clamp"))
    } else {
        Cow::Borrowed(source)
    }
}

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
pub fn compile_stylesheet_bincode(
    path: &str,
    source: &str,
    global_scope: bool,
) -> CompiledBincodeStyleSheet {
    let mut resource = StyleSheetResource::new();
    let normalized = normalize_skyline_css(source);
    let effective = if global_scope {
        sanitize_global_host_selector(normalized.as_ref())
    } else {
        normalized
    };
    let warnings = resource
        .add_source(path, effective.as_ref())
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
