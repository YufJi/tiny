//! Binary `"TSNO"` v1 decoder for service-owned `NodeOperation` streams (ADR-0037 Phase 2).
//!
//! Bit-exact counterpart to TypeScript `packages/runtime/src/tree-protocol/tsno.ts`.
//! Decodes all 22 `SkylineOp` variants directly from a contiguous little-endian byte slice
//! and skips WebView-only opcodes cleanly without allocating intermediate JSON trees.

use std::collections::HashMap;

use serde_json::Value;

use crate::ops::SkylineOp;

pub const TSNO_MAGIC: [u8; 4] = *b"TSNO";
pub const TSNO_VERSION: u16 = 1;
pub const TSNO_FLAG_COMPOSED: u16 = 1 << 0;
const TSNO_NONE_STR: u32 = u32::MAX;

const OP_CREATE_ELEMENT: u8 = 0x01;
const OP_CREATE_TEXT: u8 = 0x02;
const OP_CREATE_COMPONENT: u8 = 0x03;
const OP_CREATE_VIRTUAL: u8 = 0x04;
const OP_CREATE_FRAGMENT: u8 = 0x05;
const OP_SET_ROOT: u8 = 0x06;
const OP_SET_COMPONENT_PATH: u8 = 0x07;
const OP_RELEASE: u8 = 0x08;

const OP_APPEND_CHILD: u8 = 0x10;
const OP_INSERT_BEFORE: u8 = 0x11;
const OP_REMOVE_CHILD: u8 = 0x12;
const OP_REPLACE_CHILD: u8 = 0x13;
const OP_SPLICE_CHILDREN: u8 = 0x14;

const OP_SET_ATTRIBUTE: u8 = 0x20;
const OP_REMOVE_ATTRIBUTE: u8 = 0x21;
const OP_SET_TEXT: u8 = 0x22;
const OP_SET_ID: u8 = 0x23;
const OP_SET_STYLE: u8 = 0x24;
const OP_SET_ANIMATED_STYLE: u8 = 0x25;
const OP_CLEAR_ANIMATED_STYLE: u8 = 0x26;
const OP_SET_STYLE_SCOPE: u8 = 0x27;
const OP_ADD_CLASS: u8 = 0x28;
const OP_REMOVE_CLASS: u8 = 0x29;
const OP_SET_CLASS_ALIAS: u8 = 0x2a;
const OP_SET_DATASET: u8 = 0x2b;

const OP_SET_SLOT: u8 = 0x30;
const OP_SET_SLOT_NAME: u8 = 0x31;
const OP_SET_SLOT_ELEMENT: u8 = 0x32;
const OP_SET_INHERIT_SLOTS: u8 = 0x33;
const OP_SET_LISTENER_STATS: u8 = 0x34;
const OP_ADD_WXS_BINDING: u8 = 0x35;
const OP_REMOVE_WXS_BINDING: u8 = 0x36;
const OP_SET_MODEL_BINDING_STAT: u8 = 0x37;

const VAL_NULL: u8 = 0;
const VAL_UNDEFINED: u8 = 1;
const VAL_FALSE: u8 = 2;
const VAL_TRUE: u8 = 3;
const VAL_I32: u8 = 4;
const VAL_F64: u8 = 5;
const VAL_STRING: u8 = 6;
const VAL_JSON: u8 = 7;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TsnoDecodeError {
    Truncated(&'static str),
    InvalidMagic,
    UnsupportedVersion(u16),
    InvalidStringTableOffset,
    InvalidUtf8,
    StringIndexOutOfBounds(u32),
    UnknownOpcode(u8),
    UnknownValueTag(u8),
    InvalidJsonValue,
}

impl std::fmt::Display for TsnoDecodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for TsnoDecodeError {}

struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
    limit: usize,
    strings: Vec<&'a str>,
}

impl<'a> Reader<'a> {
    fn read_u8(&mut self) -> Result<u8, TsnoDecodeError> {
        if self.pos + 1 > self.limit {
            return Err(TsnoDecodeError::Truncated("u8"));
        }
        let v = self.bytes[self.pos];
        self.pos += 1;
        Ok(v)
    }

    fn read_u32(&mut self) -> Result<u32, TsnoDecodeError> {
        if self.pos + 4 > self.limit {
            return Err(TsnoDecodeError::Truncated("u32"));
        }
        let v = u32::from_le_bytes(self.bytes[self.pos..self.pos + 4].try_into().unwrap());
        self.pos += 4;
        Ok(v)
    }

    fn read_i32(&mut self) -> Result<i32, TsnoDecodeError> {
        if self.pos + 4 > self.limit {
            return Err(TsnoDecodeError::Truncated("i32"));
        }
        let v = i32::from_le_bytes(self.bytes[self.pos..self.pos + 4].try_into().unwrap());
        self.pos += 4;
        Ok(v)
    }

    fn read_f64(&mut self) -> Result<f64, TsnoDecodeError> {
        if self.pos + 8 > self.limit {
            return Err(TsnoDecodeError::Truncated("f64"));
        }
        let v = f64::from_le_bytes(self.bytes[self.pos..self.pos + 8].try_into().unwrap());
        self.pos += 8;
        Ok(v)
    }

    fn read_str(&mut self) -> Result<String, TsnoDecodeError> {
        let idx = self.read_u32()?;
        self.strings
            .get(idx as usize)
            .map(|s| (*s).to_owned())
            .ok_or(TsnoDecodeError::StringIndexOutOfBounds(idx))
    }

    fn read_opt_str(&mut self) -> Result<Option<String>, TsnoDecodeError> {
        let idx = self.read_u32()?;
        if idx == TSNO_NONE_STR {
            return Ok(None);
        }
        self.strings
            .get(idx as usize)
            .map(|s| Some((*s).to_owned()))
            .ok_or(TsnoDecodeError::StringIndexOutOfBounds(idx))
    }

    fn read_str_list(&mut self) -> Result<Vec<String>, TsnoDecodeError> {
        let count = self.read_u32()? as usize;
        let mut out = Vec::with_capacity(count);
        for _ in 0..count {
            out.push(self.read_str()?);
        }
        Ok(out)
    }

    fn skip_str_list(&mut self) -> Result<(), TsnoDecodeError> {
        let count = self.read_u32()? as usize;
        for _ in 0..count {
            let idx = self.read_u32()?;
            if (idx as usize) >= self.strings.len() {
                return Err(TsnoDecodeError::StringIndexOutOfBounds(idx));
            }
        }
        Ok(())
    }

    fn read_typed_value(&mut self) -> Result<Value, TsnoDecodeError> {
        match self.read_u8()? {
            VAL_NULL | VAL_UNDEFINED => Ok(Value::Null),
            VAL_FALSE => Ok(Value::Bool(false)),
            VAL_TRUE => Ok(Value::Bool(true)),
            VAL_I32 => Ok(Value::Number(self.read_i32()?.into())),
            VAL_F64 => {
                let f = self.read_f64()?;
                Ok(serde_json::Number::from_f64(f)
                    .map(Value::Number)
                    .unwrap_or(Value::Null))
            }
            VAL_STRING => Ok(Value::String(self.read_str()?)),
            VAL_JSON => {
                let raw = self.read_str()?;
                serde_json::from_str(&raw).map_err(|_| TsnoDecodeError::InvalidJsonValue)
            }
            tag => Err(TsnoDecodeError::UnknownValueTag(tag)),
        }
    }
}

/// Decode a `"TSNO"` v1 binary batch into `Vec<SkylineOp>`.
/// WebView-only opcodes (e.g. `CreateComponent`, `SetSlot`, `AddWxsBinding`) are skipped cleanly.
pub fn decode_tsno_skyline_ops(bytes: &[u8]) -> Result<Vec<SkylineOp>, TsnoDecodeError> {
    if bytes.len() < 16 {
        return Err(TsnoDecodeError::Truncated("header"));
    }
    if bytes[0..4] != TSNO_MAGIC {
        return Err(TsnoDecodeError::InvalidMagic);
    }
    let version = u16::from_le_bytes([bytes[4], bytes[5]]);
    if version != TSNO_VERSION {
        return Err(TsnoDecodeError::UnsupportedVersion(version));
    }
    let op_count = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let string_table_off = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    if string_table_off < 16 || string_table_off + 4 > bytes.len() {
        return Err(TsnoDecodeError::InvalidStringTableOffset);
    }

    let mut st_pos = string_table_off;
    let string_count = u32::from_le_bytes(bytes[st_pos..st_pos + 4].try_into().unwrap()) as usize;
    st_pos += 4;
    let mut strings = Vec::with_capacity(string_count);
    for _ in 0..string_count {
        if st_pos + 4 > bytes.len() {
            return Err(TsnoDecodeError::Truncated("string_len"));
        }
        let len = u32::from_le_bytes(bytes[st_pos..st_pos + 4].try_into().unwrap()) as usize;
        st_pos += 4;
        if st_pos + len > bytes.len() {
            return Err(TsnoDecodeError::Truncated("string_bytes"));
        }
        let s = std::str::from_utf8(&bytes[st_pos..st_pos + len])
            .map_err(|_| TsnoDecodeError::InvalidUtf8)?;
        strings.push(s);
        st_pos += len;
    }

    let mut reader = Reader {
        bytes,
        pos: 16,
        limit: string_table_off,
        strings,
    };

    let mut ops = Vec::with_capacity(op_count);
    for _ in 0..op_count {
        let opcode = reader.read_u8()?;
        match opcode {
            OP_CREATE_ELEMENT => {
                let id = reader.read_str()?;
                let tag = reader.read_str()?;
                let styling_name = reader.read_opt_str()?;
                reader.skip_str_list()?; // scopes
                reader.skip_str_list()?; // scopeChain
                ops.push(SkylineOp::CreateElement {
                    id,
                    tag,
                    styling_name,
                });
            }
            OP_CREATE_TEXT => {
                let id = reader.read_str()?;
                let text = reader.read_str()?;
                ops.push(SkylineOp::CreateText { id, text });
            }
            OP_CREATE_COMPONENT => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_u8()?;
                let _ = reader.read_opt_str()?;
                let _ = reader.read_opt_str()?;
                let _ = reader.read_i32()?;
                reader.skip_str_list()?;
                reader.skip_str_list()?;
                reader.skip_str_list()?;
            }
            OP_CREATE_VIRTUAL => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                reader.skip_str_list()?;
                reader.skip_str_list()?;
            }
            OP_CREATE_FRAGMENT => {
                let id = reader.read_str()?;
                ops.push(SkylineOp::CreateFragment { id });
            }
            OP_SET_ROOT => {
                let id = reader.read_str()?;
                ops.push(SkylineOp::SetRoot { id });
            }
            OP_SET_COMPONENT_PATH => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
            }
            OP_RELEASE => {
                let id = reader.read_str()?;
                ops.push(SkylineOp::Release { id });
            }
            OP_APPEND_CHILD => {
                let parent = reader.read_str()?;
                let child = reader.read_str()?;
                ops.push(SkylineOp::AppendChild { parent, child });
            }
            OP_INSERT_BEFORE => {
                let parent = reader.read_str()?;
                let child = reader.read_str()?;
                let before = reader.read_opt_str()?;
                ops.push(SkylineOp::InsertBefore {
                    parent,
                    child,
                    before,
                });
            }
            OP_REMOVE_CHILD => {
                let parent = reader.read_str()?;
                let child = reader.read_str()?;
                ops.push(SkylineOp::RemoveChild { parent, child });
            }
            OP_REPLACE_CHILD => {
                let parent = reader.read_str()?;
                let child = reader.read_str()?;
                let old_child = reader.read_str()?;
                ops.push(SkylineOp::ReplaceChild {
                    parent,
                    child,
                    old_child,
                });
            }
            OP_SPLICE_CHILDREN => {
                let parent = reader.read_str()?;
                let before = reader.read_opt_str()?;
                let delete_count = reader.read_u32()? as usize;
                let children = reader.read_str_list()?;
                ops.push(SkylineOp::SpliceChildren {
                    parent,
                    before,
                    delete_count,
                    children,
                });
            }
            OP_SET_ATTRIBUTE => {
                let id = reader.read_str()?;
                let name = reader.read_str()?;
                let value = reader.read_typed_value()?;
                ops.push(SkylineOp::SetAttribute { id, name, value });
            }
            OP_REMOVE_ATTRIBUTE => {
                let id = reader.read_str()?;
                let name = reader.read_str()?;
                ops.push(SkylineOp::RemoveAttribute { id, name });
            }
            OP_SET_TEXT => {
                let id = reader.read_str()?;
                let text = reader.read_str()?;
                ops.push(SkylineOp::SetText { id, text });
            }
            OP_SET_ID => {
                let id = reader.read_str()?;
                let value = reader.read_str()?;
                ops.push(SkylineOp::SetId { id, value });
            }
            OP_SET_STYLE => {
                let id = reader.read_str()?;
                let value = reader.read_str()?;
                ops.push(SkylineOp::SetStyle { id, value });
            }
            OP_SET_ANIMATED_STYLE => {
                let id = reader.read_str()?;
                let value = reader.read_str()?;
                ops.push(SkylineOp::SetAnimatedStyle { id, value });
            }
            OP_CLEAR_ANIMATED_STYLE => {
                let id = reader.read_str()?;
                let _has_props = reader.read_u8()?;
                let properties = reader.read_str_list()?;
                ops.push(SkylineOp::ClearAnimatedStyle { id, properties });
            }
            OP_SET_STYLE_SCOPE => {
                let id = reader.read_str()?;
                let style_scope = reader.read_u32()? as usize;
                let flags = reader.read_u8()?;
                let extra = reader.read_u32()? as usize;
                let host = reader.read_u32()? as usize;
                ops.push(SkylineOp::SetStyleScope {
                    id,
                    style_scope,
                    extra_style_scope: if (flags & (1 << 0)) != 0 {
                        Some(extra)
                    } else {
                        None
                    },
                    host_style_scope: if (flags & (1 << 1)) != 0 {
                        Some(host)
                    } else {
                        None
                    },
                });
            }
            OP_ADD_CLASS => {
                let id = reader.read_str()?;
                let value = reader.read_str()?;
                let has_scope = reader.read_u8()? != 0;
                let scope = reader.read_u32()? as usize;
                ops.push(SkylineOp::AddClass {
                    id,
                    value,
                    scope: has_scope.then_some(scope),
                });
            }
            OP_REMOVE_CLASS => {
                let id = reader.read_str()?;
                let value = reader.read_str()?;
                let has_scope = reader.read_u8()? != 0;
                let scope = reader.read_u32()? as usize;
                ops.push(SkylineOp::RemoveClass {
                    id,
                    value,
                    scope: has_scope.then_some(scope),
                });
            }
            OP_SET_CLASS_ALIAS => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                reader.skip_str_list()?;
            }
            OP_SET_DATASET => {
                let id = reader.read_str()?;
                let name = reader.read_str()?;
                let value = reader.read_typed_value()?;
                ops.push(SkylineOp::SetDataset { id, name, value });
            }
            OP_SET_SLOT | OP_SET_SLOT_NAME => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
            }
            OP_SET_SLOT_ELEMENT => {
                let _ = reader.read_str()?;
                let _ = reader.read_opt_str()?;
            }
            OP_SET_INHERIT_SLOTS => {
                let _ = reader.read_str()?;
            }
            OP_SET_LISTENER_STATS => {
                let id = reader.read_str()?;
                let event = reader.read_str()?;
                let capture = reader.read_u8()? != 0;
                let mut_level = reader.read_u8()?;
                ops.push(SkylineOp::SetListenerStats {
                    id,
                    event,
                    capture,
                    mut_level,
                });
            }
            OP_ADD_WXS_BINDING => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_u8()?;
                reader.skip_str_list()?;
            }
            OP_REMOVE_WXS_BINDING => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_u8()?;
            }
            OP_SET_MODEL_BINDING_STAT => {
                let _ = reader.read_str()?;
                let _ = reader.read_str()?;
                let _ = reader.read_u8()?;
            }
            other => return Err(TsnoDecodeError::UnknownOpcode(other)),
        }
    }

    Ok(ops)
}

struct Writer {
    body: Vec<u8>,
    strings: Vec<String>,
    string_index: HashMap<String, u32>,
}

impl Writer {
    fn new() -> Self {
        Self {
            body: Vec::with_capacity(256),
            strings: Vec::new(),
            string_index: HashMap::new(),
        }
    }

    fn u8(&mut self, v: u8) {
        self.body.push(v);
    }

    fn u32(&mut self, v: u32) {
        self.body.extend_from_slice(&v.to_le_bytes());
    }

    fn i32(&mut self, v: i32) {
        self.body.extend_from_slice(&v.to_le_bytes());
    }

    fn f64(&mut self, v: f64) {
        self.body.extend_from_slice(&v.to_le_bytes());
    }

    fn intern(&mut self, s: &str) -> u32 {
        if let Some(&idx) = self.string_index.get(s) {
            return idx;
        }
        let idx = self.strings.len() as u32;
        self.strings.push(s.to_owned());
        self.string_index.insert(s.to_owned(), idx);
        idx
    }

    fn str(&mut self, s: &str) {
        let idx = self.intern(s);
        self.u32(idx);
    }

    fn opt_str(&mut self, s: Option<&str>) {
        match s {
            Some(v) => self.str(v),
            None => self.u32(TSNO_NONE_STR),
        }
    }

    fn str_list(&mut self, list: &[String]) {
        self.u32(list.len() as u32);
        for item in list {
            self.str(item);
        }
    }

    fn typed_value(&mut self, value: &Value) {
        match value {
            Value::Null => self.u8(VAL_NULL),
            Value::Bool(false) => self.u8(VAL_FALSE),
            Value::Bool(true) => self.u8(VAL_TRUE),
            Value::Number(n) => {
                if let Some(i) = n.as_i64() {
                    if i >= i32::MIN as i64 && i <= i32::MAX as i64 {
                        self.u8(VAL_I32);
                        self.i32(i as i32);
                        return;
                    }
                }
                self.u8(VAL_F64);
                self.f64(n.as_f64().unwrap_or(0.0));
            }
            Value::String(s) => {
                self.u8(VAL_STRING);
                self.str(s);
            }
            Value::Array(_) | Value::Object(_) => {
                self.u8(VAL_JSON);
                let json = serde_json::to_string(value).unwrap_or_else(|_| "null".to_string());
                self.str(&json);
            }
        }
    }

    fn finish(self, op_count: u32, flags: u16) -> Vec<u8> {
        let string_table_off = (16 + self.body.len()) as u32;
        let mut out = Vec::with_capacity(string_table_off as usize + 64);
        out.extend_from_slice(&TSNO_MAGIC);
        out.extend_from_slice(&TSNO_VERSION.to_le_bytes());
        out.extend_from_slice(&flags.to_le_bytes());
        out.extend_from_slice(&op_count.to_le_bytes());
        out.extend_from_slice(&string_table_off.to_le_bytes());
        out.extend_from_slice(&self.body);
        out.extend_from_slice(&(self.strings.len() as u32).to_le_bytes());
        for s in &self.strings {
            let bytes = s.as_bytes();
            out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(bytes);
        }
        out
    }
}

/// Encode `SkylineOp` slice into a `"TSNO"` v1 binary batch (with `TSNO_FLAG_COMPOSED`).
pub fn encode_tsno_skyline_ops(ops: &[SkylineOp]) -> Vec<u8> {
    let mut w = Writer::new();
    for op in ops {
        match op {
            SkylineOp::CreateElement {
                id,
                tag,
                styling_name,
            } => {
                w.u8(OP_CREATE_ELEMENT);
                w.str(id);
                w.str(tag);
                w.opt_str(styling_name.as_deref());
                w.u32(0); // scopes
                w.u32(0); // scopeChain
            }
            SkylineOp::CreateText { id, text } => {
                w.u8(OP_CREATE_TEXT);
                w.str(id);
                w.str(text);
            }
            SkylineOp::CreateFragment { id } => {
                w.u8(OP_CREATE_FRAGMENT);
                w.str(id);
            }
            SkylineOp::SetRoot { id } => {
                w.u8(OP_SET_ROOT);
                w.str(id);
            }
            SkylineOp::AppendChild { parent, child } => {
                w.u8(OP_APPEND_CHILD);
                w.str(parent);
                w.str(child);
            }
            SkylineOp::InsertBefore {
                parent,
                child,
                before,
            } => {
                w.u8(OP_INSERT_BEFORE);
                w.str(parent);
                w.str(child);
                w.opt_str(before.as_deref());
            }
            SkylineOp::RemoveChild { parent, child } => {
                w.u8(OP_REMOVE_CHILD);
                w.str(parent);
                w.str(child);
            }
            SkylineOp::ReplaceChild {
                parent,
                child,
                old_child,
            } => {
                w.u8(OP_REPLACE_CHILD);
                w.str(parent);
                w.str(child);
                w.str(old_child);
            }
            SkylineOp::SpliceChildren {
                parent,
                before,
                delete_count,
                children,
            } => {
                w.u8(OP_SPLICE_CHILDREN);
                w.str(parent);
                w.opt_str(before.as_deref());
                w.u32(*delete_count as u32);
                w.str_list(children);
            }
            SkylineOp::Release { id } => {
                w.u8(OP_RELEASE);
                w.str(id);
            }
            SkylineOp::SetId { id, value } => {
                w.u8(OP_SET_ID);
                w.str(id);
                w.str(value);
            }
            SkylineOp::SetStyleScope {
                id,
                style_scope,
                extra_style_scope,
                host_style_scope,
            } => {
                w.u8(OP_SET_STYLE_SCOPE);
                w.str(id);
                w.u32(*style_scope as u32);
                let mut flags = 0u8;
                if extra_style_scope.is_some() {
                    flags |= 1 << 0;
                }
                if host_style_scope.is_some() {
                    flags |= 1 << 1;
                }
                w.u8(flags);
                w.u32(extra_style_scope.unwrap_or(0) as u32);
                w.u32(host_style_scope.unwrap_or(0) as u32);
            }
            SkylineOp::AddClass { id, value, scope } => {
                w.u8(OP_ADD_CLASS);
                w.str(id);
                w.str(value);
                w.u8(if scope.is_some() { 1 } else { 0 });
                w.u32(scope.unwrap_or(0) as u32);
            }
            SkylineOp::RemoveClass { id, value, scope } => {
                w.u8(OP_REMOVE_CLASS);
                w.str(id);
                w.str(value);
                w.u8(if scope.is_some() { 1 } else { 0 });
                w.u32(scope.unwrap_or(0) as u32);
            }
            SkylineOp::SetStyle { id, value } => {
                w.u8(OP_SET_STYLE);
                w.str(id);
                w.str(value);
            }
            SkylineOp::SetAnimatedStyle { id, value } => {
                w.u8(OP_SET_ANIMATED_STYLE);
                w.str(id);
                w.str(value);
            }
            SkylineOp::ClearAnimatedStyle { id, properties } => {
                w.u8(OP_CLEAR_ANIMATED_STYLE);
                w.str(id);
                w.u8(if properties.is_empty() { 0 } else { 1 });
                w.str_list(properties);
            }
            SkylineOp::SetAttribute { id, name, value } => {
                w.u8(OP_SET_ATTRIBUTE);
                w.str(id);
                w.str(name);
                w.typed_value(value);
            }
            SkylineOp::RemoveAttribute { id, name } => {
                w.u8(OP_REMOVE_ATTRIBUTE);
                w.str(id);
                w.str(name);
            }
            SkylineOp::SetText { id, text } => {
                w.u8(OP_SET_TEXT);
                w.str(id);
                w.str(text);
            }
            SkylineOp::SetDataset { id, name, value } => {
                w.u8(OP_SET_DATASET);
                w.str(id);
                w.str(name);
                w.typed_value(value);
            }
            SkylineOp::SetListenerStats {
                id,
                event,
                capture,
                mut_level,
            } => {
                w.u8(OP_SET_LISTENER_STATS);
                w.str(id);
                w.str(event);
                w.u8(if *capture { 1 } else { 0 });
                w.u8(*mut_level);
            }
        }
    }
    w.finish(ops.len() as u32, TSNO_FLAG_COMPOSED)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Golden TSNO v1 byte vector matching `packages/runtime/tests/tsno.test.ts`:
    /// [
    ///   { op: 'createElement', id: 'n1', tag: 'view', stylingName: 'view' },
    ///   { op: 'setRoot', id: 'n1' },
    ///   { op: 'setAttribute', id: 'n1', name: 'count', value: 42 },
    ///   { op: 'addClass', id: 'n1', value: 'card', scope: 2 }
    /// ]
    const GOLDEN_BYTES: &[u8] = &[
        // Header: magic="TSNO", version=1, flags=1 (composed), op_count=4, string_table_off=70 (0x46)
        0x54, 0x53, 0x4e, 0x4f, 0x01, 0x00, 0x01, 0x00, 0x04, 0x00, 0x00, 0x00, 0x46, 0x00, 0x00,
        0x00,
        // Op 0: CreateElement(id=0("n1"), tag=1("view"), stylingName=1("view"), scopes=0, scopeChain=0) -> 21 bytes
        0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        // Op 1: SetRoot(id=0("n1")) -> 5 bytes
        0x06, 0x00, 0x00, 0x00, 0x00,
        // Op 2: SetAttribute(id=0("n1"), name=2("count"), tag=I32(4), val=42) -> 14 bytes
        0x20, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x04, 0x2a, 0x00, 0x00, 0x00,
        // Op 3: AddClass(id=0("n1"), value=3("card"), hasScope=1, scope=2) -> 14 bytes
        0x28, 0x00, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x02, 0x00, 0x00, 0x00,
        // String table (4 strings): "n1", "view", "count", "card"
        0x04, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, b'n', b'1', 0x04, 0x00, 0x00, 0x00, b'v',
        b'i', b'e', b'w', 0x05, 0x00, 0x00, 0x00, b'c', b'o', b'u', b'n', b't', 0x04, 0x00, 0x00,
        0x00, b'c', b'a', b'r', b'd',
    ];

    #[test]
    fn decodes_golden_tsno_vector_bit_exact() {
        let ops = decode_tsno_skyline_ops(GOLDEN_BYTES).expect("golden TSNO vector should decode");
        assert_eq!(encode_tsno_skyline_ops(&ops), GOLDEN_BYTES);
        assert_eq!(
            ops,
            vec![
                SkylineOp::CreateElement {
                    id: "n1".to_string(),
                    tag: "view".to_string(),
                    styling_name: Some("view".to_string()),
                },
                SkylineOp::SetRoot {
                    id: "n1".to_string(),
                },
                SkylineOp::SetAttribute {
                    id: "n1".to_string(),
                    name: "count".to_string(),
                    value: json!(42),
                },
                SkylineOp::AddClass {
                    id: "n1".to_string(),
                    value: "card".to_string(),
                    scope: Some(2),
                },
            ]
        );
    }

    #[test]
    fn rejects_invalid_magic_and_truncated_headers() {
        assert_eq!(
            decode_tsno_skyline_ops(&[0; 8]),
            Err(TsnoDecodeError::Truncated("header"))
        );
        assert_eq!(
            decode_tsno_skyline_ops(&[0; 16]),
            Err(TsnoDecodeError::InvalidMagic)
        );
    }
}
