//! Lightweight CSS Custom Properties (`var(--x)`) preprocessing for Skyline.
//!
//! WeChat's Skyline renders WeUI with `--weui-*` design tokens declared on `page`.
//! `float-pigment-css 0.10.5` parses `var()` but its Rust group API does not expose
//! per-node custom-property lookup, so declarations silently become invalid.
//! This module resolves page-level declarations into concrete values before the
//! stylesheet is handed to `float-pigment-css`.

use std::collections::{HashMap, HashSet};

fn is_quote(b: u8) -> bool {
    b == b'"' || b == b'\''
}

/// Index of the `}` matching the `{` at `open` (respects strings and comments).
fn find_block_end(css: &str, open: usize) -> usize {
    let b = css.as_bytes();
    let mut depth: i32 = 0;
    let mut i = open;
    while i < b.len() {
        if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'*' {
            i += 2;
            while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(b.len());
            continue;
        }
        if is_quote(b[i]) {
            let q = b[i];
            i += 1;
            while i < b.len() && b[i] != q {
                if b[i] == b'\\' {
                    i += 1;
                }
                i += 1;
            }
            i = (i + 1).min(b.len());
            continue;
        }
        match b[i] {
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return i;
                }
            }
            _ => {}
        }
        i += 1;
    }
    b.len().saturating_sub(1)
}

fn strip_comments(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'*' {
            i += 2;
            while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(b.len());
            continue;
        }
        let ch = s[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Collect `--name: value` declarations from rules that can apply to the
/// page root (`page`, `:root`, or `[data-weui-theme=light]`).
pub fn collect_page_custom_properties(css: &str, out: &mut HashMap<String, String>) {
    let b = css.as_bytes();
    let mut i = 0usize;
    let mut seg_start = 0usize;
    while i < b.len() {
        if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'*' {
            i += 2;
            while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(b.len());
            continue;
        }
        if b[i] == b'{' {
            let prelude = strip_comments(&css[seg_start..i]);
            let prelude = prelude.trim().to_lowercase();
            let end = find_block_end(css, i);
            if !prelude.starts_with('@')
                && !prelude.contains("dark")
                && (prelude.contains("page") || prelude.contains(":root"))
            {
                parse_custom_decls(&css[i + 1..end], out);
            }
            i = end + 1;
            seg_start = i;
            continue;
        }
        i += 1;
    }
}

fn parse_custom_decls(body: &str, out: &mut HashMap<String, String>) {
    let b = body.as_bytes();
    let mut depth: i32 = 0;
    let mut start = 0usize;
    let mut i = 0usize;
    while i <= b.len() {
        if i < b.len() && is_quote(b[i]) {
            let q = b[i];
            i += 1;
            while i < b.len() && b[i] != q {
                if b[i] == b'\\' {
                    i += 1;
                }
                i += 1;
            }
            i += 1;
            continue;
        }
        if i < b.len() {
            match b[i] {
                b'(' | b'[' | b'{' => depth += 1,
                b')' | b']' | b'}' => depth -= 1,
                b';' if depth <= 0 => {
                    take_custom_decl(&body[start..i], out);
                    start = i + 1;
                }
                _ => {}
            }
        }
        if i == b.len() {
            take_custom_decl(&body[start..], out);
            break;
        }
        i += 1;
    }
}

fn take_custom_decl(decl: &str, out: &mut HashMap<String, String>) {
    let Some(colon) = decl.find(':') else { return };
    let name = decl[..colon].trim();
    if name.starts_with("--") && name.len() > 2 {
        let value = decl[colon + 1..].trim().trim_end_matches("!important").trim();
        if !value.is_empty() {
            out.insert(name.to_string(), value.to_string());
        }
    }
}

/// Replace every `var(--name[, fallback])` in `css` using `vars`.
pub fn substitute_css_variables(css: &str, vars: &HashMap<String, String>) -> String {
    if vars.is_empty() || !css.contains("var(") {
        return css.to_string();
    }
    let mut visited = HashSet::new();
    substitute_pass(css, vars, &mut visited)
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

fn substitute_pass(css: &str, vars: &HashMap<String, String>, visited: &mut HashSet<String>) -> String {
    let b = css.as_bytes();
    let mut out = String::with_capacity(css.len());
    let mut i = 0usize;
    while i < b.len() {
        if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'*' {
            let start = i;
            i += 2;
            while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(b.len());
            out.push_str(&css[start..i]);
            continue;
        }
        if is_quote(b[i]) {
            let q = b[i];
            let start = i;
            i += 1;
            while i < b.len() && b[i] != q {
                if b[i] == b'\\' {
                    i += 1;
                }
                i += 1;
            }
            i = (i + 1).min(b.len());
            out.push_str(&css[start..i]);
            continue;
        }
        let boundary = i == 0 || !is_ident_byte(b[i - 1]);
        if boundary && css[i..].starts_with("var(") {
            if let Some(close) = find_matching_paren(css, i + 3) {
                let inner = &css[i + 4..close];
                out.push_str(&resolve_inner(inner, vars, visited));
                i = close + 1;
                continue;
            }
        }
        let ch = css[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn find_matching_paren(css: &str, open: usize) -> Option<usize> {
    let b = css.as_bytes();
    if b.get(open) != Some(&b'(') {
        return None;
    }
    let mut depth: i32 = 0;
    let mut i = open;
    while i < b.len() {
        if is_quote(b[i]) {
            let q = b[i];
            i += 1;
            while i < b.len() && b[i] != q {
                if b[i] == b'\\' {
                    i += 1;
                }
                i += 1;
            }
            i += 1;
            continue;
        }
        match b[i] {
            b'(' => depth += 1,
            b')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn resolve_inner(inner: &str, vars: &HashMap<String, String>, visited: &mut HashSet<String>) -> String {
    // Split name and fallback at the first comma outside nested functions.
    let b = inner.as_bytes();
    let mut depth = 0i32;
    let mut split: Option<usize> = None;
    for (i, &byte) in b.iter().enumerate() {
        match byte {
            b'(' => depth += 1,
            b')' => depth -= 1,
            b',' if depth == 0 => {
                split = Some(i);
                break;
            }
            _ => {}
        }
    }
    let (name, fallback) = match split {
        Some(idx) => (inner[..idx].trim(), Some(inner[idx + 1..].trim())),
        None => (inner.trim(), None),
    };
    if name.starts_with("--") && name.len() > 2 {
        if let Some(value) = vars.get(name) {
            if visited.insert(name.to_string()) {
                let resolved = substitute_pass(value, vars, visited);
                visited.remove(name);
                if !resolved.trim().is_empty() {
                    return resolved.trim().to_string();
                }
            }
        }
    }
    match fallback {
        Some(fb) => substitute_pass(fb, vars, visited).trim().to_string(),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_page_tokens_and_fallbacks() {
        let css = "page { --bg: #ffffff; --fg: var(--accent, #06ae56); }\n@page { x: y }\n.box { background-color: var(--bg); color: var(--fg); border-color: var(--missing, red); }";
        let mut vars = HashMap::new();
        collect_page_custom_properties(css, &mut vars);
        assert_eq!(vars.get("--bg").map(String::as_str), Some("#ffffff"));
        let out = substitute_css_variables(css, &vars);
        assert!(out.contains("background-color: #ffffff;"));
        assert!(out.contains("color: var(--accent, #06ae56);") || out.contains("color: #06ae56;"));
        assert!(out.contains("border-color: red;"));
    }

    #[test]
    fn skips_dark_media_custom_properties() {
        let css = "page { --bg: #ffffff; }\n@media (prefers-color-scheme: dark) { page { --bg: #000000; } }";
        let mut vars = HashMap::new();
        collect_page_custom_properties(css, &mut vars);
        assert_eq!(vars.get("--bg").map(String::as_str), Some("#ffffff"));
    }

    #[test]
    fn substitutes_nested_vars_and_cycles() {
        let mut vars = HashMap::new();
        vars.insert("--a".into(), "var(--b)".into());
        vars.insert("--b".into(), "#123456".into());
        vars.insert("--c".into(), "var(--d)".into());
        vars.insert("--d".into(), "var(--c)".into());
        let out = substitute_css_variables(".x{color:var(--a);background:var(--c, blue)}", &vars);
        assert!(out.contains("color:#123456"));
        assert!(out.contains("background:blue"));
    }
}
