import type { NodeOperation } from './node-ops'

/**
 * Unified binary wire format for service-owned `NodeOperation` streams (ADR-0037 Phase 2).
 *
 * Layout (little-endian):
 *   Header (16 bytes):
 *     0..4   magic:            [u8; 4] = "TSNO" (0x54, 0x53, 0x4E, 0x4F)
 *     4..6   version:          u16     = 1
 *     6..8   flags:            u16     (bit0 = composed / skyline mode)
 *     8..12  op_count:         u32
 *     12..16 string_table_off: u32
 *   Body:
 *     op_count records (opcode: u8 + fixed-width fields & u32 string indices)
 *   String Table (at string_table_off):
 *     string_count: u32
 *     entries: [byte_len: u32, utf8_bytes: [u8; byte_len]]
 *
 * Shared bit-for-bit with Rust `native/skyline-core/src/tsno.rs`.
 */

export const TSNO_MAGIC = 0x4f4e5354 // "TSNO" in little-endian u32
export const TSNO_VERSION = 1
export const TSNO_FLAG_COMPOSED = 1 << 0
export const TSNO_NONE_STR = 0xffffffff

export const TSNO_OP = Object.freeze({
  CreateElement: 0x01,
  CreateText: 0x02,
  CreateComponent: 0x03,
  CreateVirtual: 0x04,
  CreateFragment: 0x05,
  SetRoot: 0x06,
  SetComponentPath: 0x07,
  Release: 0x08,

  AppendChild: 0x10,
  InsertBefore: 0x11,
  RemoveChild: 0x12,
  ReplaceChild: 0x13,
  SpliceChildren: 0x14,

  SetAttribute: 0x20,
  RemoveAttribute: 0x21,
  SetText: 0x22,
  SetId: 0x23,
  SetStyle: 0x24,
  SetAnimatedStyle: 0x25,
  ClearAnimatedStyle: 0x26,
  SetStyleScope: 0x27,
  AddClass: 0x28,
  RemoveClass: 0x29,
  SetClassAlias: 0x2a,
  SetDataset: 0x2b,

  SetSlot: 0x30,
  SetSlotName: 0x31,
  SetSlotElement: 0x32,
  SetInheritSlots: 0x33,
  SetListenerStats: 0x34,
  AddWxsBinding: 0x35,
  RemoveWxsBinding: 0x36,
  SetModelBindingStat: 0x37,
} as const)

const VAL_NULL = 0
const VAL_UNDEFINED = 1
const VAL_FALSE = 2
const VAL_TRUE = 3
const VAL_I32 = 4
const VAL_F64 = 5
const VAL_STRING = 6
const VAL_JSON = 7

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null

function encodeUtf8(str: string): Uint8Array {
  if (textEncoder) return textEncoder.encode(str)
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000
        i++
      }
    }
    if (code < 0x80) {
      out.push(code)
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return new Uint8Array(out)
}

function decodeUtf8(bytes: Uint8Array, start: number, len: number): string {
  const slice = bytes.subarray(start, start + len)
  if (textDecoder) return textDecoder.decode(slice)
  let out = ''
  let i = 0
  while (i < slice.length) {
    const b0 = slice[i++]!
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = slice[i++]! & 0x3f
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1)
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = slice[i++]! & 0x3f
      const b2 = slice[i++]! & 0x3f
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2)
    } else {
      const b1 = slice[i++]! & 0x3f
      const b2 = slice[i++]! & 0x3f
      const b3 = slice[i++]! & 0x3f
      const cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
    }
  }
  return out
}

export class TsnoWriter {
  private buf: Uint8Array
  private view: DataView
  private pos = 16 // Reserve 16-byte TSNO header
  private opCount = 0
  private readonly strings: string[] = []
  private readonly stringIndex = new Map<string, number>()

  constructor(initialCapacity = 512) {
    const cap = Math.max(64, initialCapacity)
    this.buf = new Uint8Array(cap)
    this.view = new DataView(this.buf.buffer)
  }

  get count(): number {
    return this.opCount
  }

  reset(): void {
    this.pos = 16
    this.opCount = 0
    this.strings.length = 0
    this.stringIndex.clear()
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra
    if (needed <= this.buf.length) return
    let nextCap = this.buf.length * 2
    while (nextCap < needed) nextCap *= 2
    const next = new Uint8Array(nextCap)
    next.set(this.buf.subarray(0, this.pos))
    this.buf = next
    this.view = new DataView(this.buf.buffer)
  }

  private u8(v: number): void {
    this.ensure(1)
    this.buf[this.pos++] = v & 0xff
  }

  private u32(v: number): void {
    this.ensure(4)
    this.view.setUint32(this.pos, v >>> 0, true)
    this.pos += 4
  }

  private i32(v: number): void {
    this.ensure(4)
    this.view.setInt32(this.pos, v | 0, true)
    this.pos += 4
  }

  private f64(v: number): void {
    this.ensure(8)
    this.view.setFloat64(this.pos, v, true)
    this.pos += 8
  }

  private intern(str: string): number {
    const existing = this.stringIndex.get(str)
    if (existing !== undefined) return existing
    const idx = this.strings.length
    this.strings.push(str)
    this.stringIndex.set(str, idx)
    return idx
  }

  private str(s: string): void {
    this.u32(this.intern(s))
  }

  private optStr(s: string | null | undefined): void {
    if (s === undefined || s === null) {
      this.u32(TSNO_NONE_STR)
    } else {
      this.u32(this.intern(s))
    }
  }

  private strList(list: readonly string[] | undefined): void {
    if (!list || list.length === 0) {
      this.u32(0)
      return
    }
    this.u32(list.length)
    for (let i = 0; i < list.length; i++) {
      this.str(list[i]!)
    }
  }

  private typedValue(value: unknown): void {
    if (value === null) {
      this.u8(VAL_NULL)
      return
    }
    if (value === undefined) {
      this.u8(VAL_UNDEFINED)
      return
    }
    const kind = typeof value
    if (kind === 'boolean') {
      this.u8(value ? VAL_TRUE : VAL_FALSE)
      return
    }
    if (kind === 'number') {
      const n = value as number
      if (Number.isInteger(n) && n >= -2147483648 && n <= 2147483647 && !Object.is(n, -0)) {
        this.u8(VAL_I32)
        this.i32(n)
      } else {
        this.u8(VAL_F64)
        this.f64(n)
      }
      return
    }
    if (kind === 'string') {
      this.u8(VAL_STRING)
      this.str(value as string)
      return
    }
    this.u8(VAL_JSON)
    const serialized = JSON.stringify(value)
    this.str(serialized === undefined ? 'null' : serialized)
  }

  push(op: NodeOperation): void {
    this.opCount += 1
    switch (op.op) {
      case 'createElement':
        this.u8(TSNO_OP.CreateElement)
        this.str(op.id)
        this.str(op.tag)
        this.optStr(op.stylingName)
        this.strList(op.scopes)
        this.strList(op.scopeChain)
        break
      case 'createText':
        this.u8(TSNO_OP.CreateText)
        this.str(op.id)
        this.str(op.text)
        break
      case 'createComponent': {
        this.u8(TSNO_OP.CreateComponent)
        this.str(op.id)
        this.str(op.shadowId)
        this.str(op.tag)
        let flags = 0
        if (op.external) flags |= 1 << 0
        if (op.virtualHost) flags |= 1 << 1
        if (op.writeIdToDOM) flags |= 1 << 2
        if (op.slotMode !== undefined) flags |= 1 << 3
        if (op.extraStyleScope === null) flags |= 1 << 4
        this.u8(flags)
        this.optStr(op.styleScope)
        this.optStr(op.extraStyleScope)
        this.i32(op.slotMode ?? 0)
        this.strList(op.externalClasses)
        this.strList(op.scopes)
        this.strList(op.scopeChain)
        break
      }
      case 'createVirtual':
        this.u8(TSNO_OP.CreateVirtual)
        this.str(op.id)
        this.str(op.name)
        this.strList(op.scopes)
        this.strList(op.scopeChain)
        break
      case 'createFragment':
        this.u8(TSNO_OP.CreateFragment)
        this.str(op.id)
        break
      case 'setRoot':
        this.u8(TSNO_OP.SetRoot)
        this.str(op.id)
        break
      case 'setComponentPath':
        this.u8(TSNO_OP.SetComponentPath)
        this.str(op.id)
        this.str(op.path)
        break
      case 'release':
        this.u8(TSNO_OP.Release)
        this.str(op.id)
        break
      case 'appendChild':
        this.u8(TSNO_OP.AppendChild)
        this.str(op.parent)
        this.str(op.child)
        break
      case 'insertBefore':
        this.u8(TSNO_OP.InsertBefore)
        this.str(op.parent)
        this.str(op.child)
        this.optStr(op.before)
        break
      case 'removeChild':
        this.u8(TSNO_OP.RemoveChild)
        this.str(op.parent)
        this.str(op.child)
        break
      case 'replaceChild':
        this.u8(TSNO_OP.ReplaceChild)
        this.str(op.parent)
        this.str(op.child)
        this.str(op.oldChild)
        break
      case 'spliceChildren':
        this.u8(TSNO_OP.SpliceChildren)
        this.str(op.parent)
        this.optStr(op.before)
        this.u32(op.deleteCount)
        this.strList(op.children)
        break
      case 'setAttribute':
        this.u8(TSNO_OP.SetAttribute)
        this.str(op.id)
        this.str(op.name)
        this.typedValue(op.value)
        break
      case 'removeAttribute':
        this.u8(TSNO_OP.RemoveAttribute)
        this.str(op.id)
        this.str(op.name)
        break
      case 'setText':
        this.u8(TSNO_OP.SetText)
        this.str(op.id)
        this.str(op.text)
        break
      case 'setId':
        this.u8(TSNO_OP.SetId)
        this.str(op.id)
        this.str(op.value)
        break
      case 'setStyle':
        this.u8(TSNO_OP.SetStyle)
        this.str(op.id)
        this.str(op.value)
        break
      case 'setAnimatedStyle':
        this.u8(TSNO_OP.SetAnimatedStyle)
        this.str(op.id)
        this.str(op.value)
        break
      case 'clearAnimatedStyle':
        this.u8(TSNO_OP.ClearAnimatedStyle)
        this.str(op.id)
        this.u8(op.properties !== undefined ? 1 : 0)
        this.strList(op.properties)
        break
      case 'setStyleScope': {
        this.u8(TSNO_OP.SetStyleScope)
        this.str(op.id)
        this.u32(op.styleScope)
        let flags = 0
        if (op.extraStyleScope !== undefined) flags |= 1 << 0
        if (op.hostStyleScope !== undefined) flags |= 1 << 1
        this.u8(flags)
        this.u32(op.extraStyleScope ?? 0)
        this.u32(op.hostStyleScope ?? 0)
        break
      }
      case 'addClass':
        this.u8(TSNO_OP.AddClass)
        this.str(op.id)
        this.str(op.value)
        this.u8(op.scope !== undefined ? 1 : 0)
        this.u32(op.scope ?? 0)
        break
      case 'removeClass':
        this.u8(TSNO_OP.RemoveClass)
        this.str(op.id)
        this.str(op.value)
        this.u8(op.scope !== undefined ? 1 : 0)
        this.u32(op.scope ?? 0)
        break
      case 'setClassAlias':
        this.u8(TSNO_OP.SetClassAlias)
        this.str(op.id)
        this.str(op.name)
        this.strList(op.targets)
        break
      case 'setDataset':
        this.u8(TSNO_OP.SetDataset)
        this.str(op.id)
        this.str(op.name)
        this.typedValue(op.value)
        break
      case 'setSlot':
        this.u8(TSNO_OP.SetSlot)
        this.str(op.id)
        this.str(op.value)
        break
      case 'setSlotName':
        this.u8(TSNO_OP.SetSlotName)
        this.str(op.id)
        this.str(op.value)
        break
      case 'setSlotElement':
        this.u8(TSNO_OP.SetSlotElement)
        this.str(op.id)
        this.optStr(op.value)
        break
      case 'setInheritSlots':
        this.u8(TSNO_OP.SetInheritSlots)
        this.str(op.id)
        break
      case 'setListenerStats':
        this.u8(TSNO_OP.SetListenerStats)
        this.str(op.id)
        this.str(op.event)
        this.u8(op.capture ? 1 : 0)
        this.u8(op.mutLevel & 0xff)
        break
      case 'addWxsBinding': {
        this.u8(TSNO_OP.AddWxsBinding)
        this.str(op.id)
        this.str(op.event)
        this.str(op.moduleId)
        let flags = 0
        if (op.catch) flags |= 1 << 0
        if (op.capture) flags |= 1 << 1
        if (op.mutated) flags |= 1 << 2
        this.u8(flags)
        this.strList(op.exportPath)
        break
      }
      case 'removeWxsBinding':
        this.u8(TSNO_OP.RemoveWxsBinding)
        this.str(op.id)
        this.str(op.event)
        this.u8(op.capture ? 1 : 0)
        break
      case 'setModelBindingStat':
        this.u8(TSNO_OP.SetModelBindingStat)
        this.str(op.id)
        this.str(op.attribute)
        this.u8(op.enabled ? 1 : 0)
        break
    }
  }

  finish(flags = 0): Uint8Array {
    const stringTableOff = this.pos
    this.u32(this.strings.length)
    for (let i = 0; i < this.strings.length; i++) {
      const encoded = encodeUtf8(this.strings[i]!)
      this.u32(encoded.length)
      this.ensure(encoded.length)
      this.buf.set(encoded, this.pos)
      this.pos += encoded.length
    }

    // Write 16-byte header
    this.view.setUint32(0, TSNO_MAGIC, true)
    this.view.setUint16(4, TSNO_VERSION, true)
    this.view.setUint16(6, flags & 0xffff, true)
    this.view.setUint32(8, this.opCount >>> 0, true)
    this.view.setUint32(12, stringTableOff >>> 0, true)

    // Return a tightly sized copy whose underlying ArrayBuffer is exact-sized (Transferable-ready).
    return this.buf.slice(0, this.pos)
  }
}

export function encodeTsno(ops: readonly NodeOperation[], flags = 0): Uint8Array {
  const writer = new TsnoWriter(Math.max(128, ops.length * 24))
  for (let i = 0; i < ops.length; i++) {
    writer.push(ops[i]!)
  }
  return writer.finish(flags)
}

export function decodeTsno(bytes: Uint8Array): NodeOperation[] {
  if (bytes.byteLength < 16) {
    throw new Error(`TSNO buffer truncated: expected at least 16 bytes, got ${bytes.byteLength}`)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = view.getUint32(0, true)
  if (magic !== TSNO_MAGIC) {
    throw new Error(`TSNO invalid magic: 0x${magic.toString(16)}`)
  }
  const version = view.getUint16(4, true)
  if (version !== TSNO_VERSION) {
    throw new Error(`TSNO unsupported version: ${version}`)
  }
  const opCount = view.getUint32(8, true)
  const stringTableOff = view.getUint32(12, true)
  if (stringTableOff < 16 || stringTableOff > bytes.byteLength - 4) {
    throw new Error(`TSNO invalid string table offset: ${stringTableOff}`)
  }

  // Decode string table first
  let stPos = stringTableOff
  const stringCount = view.getUint32(stPos, true)
  stPos += 4
  const strings: string[] = new Array(stringCount)
  for (let i = 0; i < stringCount; i++) {
    if (stPos + 4 > bytes.byteLength) throw new Error('TSNO truncated string length')
    const len = view.getUint32(stPos, true)
    stPos += 4
    if (stPos + len > bytes.byteLength) throw new Error('TSNO truncated string bytes')
    strings[i] = decodeUtf8(bytes, stPos, len)
    stPos += len
  }

  let pos = 16
  const readU8 = (): number => {
    if (pos + 1 > stringTableOff) throw new Error('TSNO body truncated (u8)')
    return bytes[pos++]!
  }
  const readU32 = (): number => {
    if (pos + 4 > stringTableOff) throw new Error('TSNO body truncated (u32)')
    const v = view.getUint32(pos, true)
    pos += 4
    return v
  }
  const readI32 = (): number => {
    if (pos + 4 > stringTableOff) throw new Error('TSNO body truncated (i32)')
    const v = view.getInt32(pos, true)
    pos += 4
    return v
  }
  const readF64 = (): number => {
    if (pos + 8 > stringTableOff) throw new Error('TSNO body truncated (f64)')
    const v = view.getFloat64(pos, true)
    pos += 8
    return v
  }
  const readStr = (): string => {
    const idx = readU32()
    if (idx >= strings.length) throw new Error(`TSNO string index out of bounds: ${idx}`)
    return strings[idx]!
  }
  const readOptStr = (): string | undefined => {
    const idx = readU32()
    if (idx === TSNO_NONE_STR) return undefined
    if (idx >= strings.length) throw new Error(`TSNO string index out of bounds: ${idx}`)
    return strings[idx]!
  }
  const readStrList = (): string[] => {
    const count = readU32()
    const list: string[] = new Array(count)
    for (let i = 0; i < count; i++) list[i] = readStr()
    return list
  }
  const readTypedValue = (): unknown => {
    const tag = readU8()
    switch (tag) {
      case VAL_NULL: return null
      case VAL_UNDEFINED: return undefined
      case VAL_FALSE: return false
      case VAL_TRUE: return true
      case VAL_I32: return readI32()
      case VAL_F64: return readF64()
      case VAL_STRING: return readStr()
      case VAL_JSON: return JSON.parse(readStr())
      default: throw new Error(`TSNO unknown value tag: ${tag}`)
    }
  }

  const ops: NodeOperation[] = new Array(opCount)
  for (let i = 0; i < opCount; i++) {
    const opcode = readU8()
    switch (opcode) {
      case TSNO_OP.CreateElement: {
        const id = readStr()
        const tag = readStr()
        const stylingName = readOptStr()
        const scopes = readStrList()
        const scopeChain = readStrList()
        ops[i] = {
          op: 'createElement',
          id,
          tag,
          ...(stylingName !== undefined ? { stylingName } : {}),
          ...(scopes.length > 0 ? { scopes } : {}),
          ...(scopeChain.length > 0 ? { scopeChain } : {}),
        }
        break
      }
      case TSNO_OP.CreateText:
        ops[i] = { op: 'createText', id: readStr(), text: readStr() }
        break
      case TSNO_OP.CreateComponent: {
        const id = readStr()
        const shadowId = readStr()
        const tag = readStr()
        const flags = readU8()
        const styleScope = readOptStr()
        const extraStyleScopeStr = readOptStr()
        const slotMode = readI32()
        const externalClasses = readStrList()
        const scopes = readStrList()
        const scopeChain = readStrList()
        ops[i] = {
          op: 'createComponent',
          id,
          shadowId,
          tag,
          ...(flags & (1 << 0) ? { external: true } : {}),
          ...(flags & (1 << 1) ? { virtualHost: true } : {}),
          ...(flags & (1 << 2) ? { writeIdToDOM: true } : {}),
          ...(styleScope !== undefined ? { styleScope } : {}),
          ...(flags & (1 << 4)
            ? { extraStyleScope: null }
            : extraStyleScopeStr !== undefined
              ? { extraStyleScope: extraStyleScopeStr }
              : {}),
          ...(flags & (1 << 3) ? { slotMode } : {}),
          ...(externalClasses.length > 0 ? { externalClasses } : {}),
          ...(scopes.length > 0 ? { scopes } : {}),
          ...(scopeChain.length > 0 ? { scopeChain } : {}),
        }
        break
      }
      case TSNO_OP.CreateVirtual: {
        const id = readStr()
        const name = readStr()
        const scopes = readStrList()
        const scopeChain = readStrList()
        ops[i] = {
          op: 'createVirtual',
          id,
          name,
          ...(scopes.length > 0 ? { scopes } : {}),
          ...(scopeChain.length > 0 ? { scopeChain } : {}),
        }
        break
      }
      case TSNO_OP.CreateFragment:
        ops[i] = { op: 'createFragment', id: readStr() }
        break
      case TSNO_OP.SetRoot:
        ops[i] = { op: 'setRoot', id: readStr() }
        break
      case TSNO_OP.SetComponentPath:
        ops[i] = { op: 'setComponentPath', id: readStr(), path: readStr() }
        break
      case TSNO_OP.Release:
        ops[i] = { op: 'release', id: readStr() }
        break
      case TSNO_OP.AppendChild:
        ops[i] = { op: 'appendChild', parent: readStr(), child: readStr() }
        break
      case TSNO_OP.InsertBefore:
        ops[i] = {
          op: 'insertBefore',
          parent: readStr(),
          child: readStr(),
          before: readOptStr() ?? null,
        }
        break
      case TSNO_OP.RemoveChild:
        ops[i] = { op: 'removeChild', parent: readStr(), child: readStr() }
        break
      case TSNO_OP.ReplaceChild:
        ops[i] = { op: 'replaceChild', parent: readStr(), child: readStr(), oldChild: readStr() }
        break
      case TSNO_OP.SpliceChildren:
        ops[i] = {
          op: 'spliceChildren',
          parent: readStr(),
          before: readOptStr() ?? null,
          deleteCount: readU32(),
          children: readStrList(),
        }
        break
      case TSNO_OP.SetAttribute:
        ops[i] = { op: 'setAttribute', id: readStr(), name: readStr(), value: readTypedValue() }
        break
      case TSNO_OP.RemoveAttribute:
        ops[i] = { op: 'removeAttribute', id: readStr(), name: readStr() }
        break
      case TSNO_OP.SetText:
        ops[i] = { op: 'setText', id: readStr(), text: readStr() }
        break
      case TSNO_OP.SetId:
        ops[i] = { op: 'setId', id: readStr(), value: readStr() }
        break
      case TSNO_OP.SetStyle:
        ops[i] = { op: 'setStyle', id: readStr(), value: readStr() }
        break
      case TSNO_OP.SetAnimatedStyle:
        ops[i] = { op: 'setAnimatedStyle', id: readStr(), value: readStr() }
        break
      case TSNO_OP.ClearAnimatedStyle: {
        const id = readStr()
        const hasProps = readU8() !== 0
        const properties = readStrList()
        ops[i] = {
          op: 'clearAnimatedStyle',
          id,
          ...(hasProps ? { properties } : {}),
        }
        break
      }
      case TSNO_OP.SetStyleScope: {
        const id = readStr()
        const styleScope = readU32()
        const flags = readU8()
        const extra = readU32()
        const host = readU32()
        ops[i] = {
          op: 'setStyleScope',
          id,
          styleScope,
          ...(flags & (1 << 0) ? { extraStyleScope: extra } : {}),
          ...(flags & (1 << 1) ? { hostStyleScope: host } : {}),
        }
        break
      }
      case TSNO_OP.AddClass: {
        const id = readStr()
        const value = readStr()
        const hasScope = readU8() !== 0
        const scope = readU32()
        ops[i] = {
          op: 'addClass',
          id,
          value,
          ...(hasScope ? { scope } : {}),
        }
        break
      }
      case TSNO_OP.RemoveClass: {
        const id = readStr()
        const value = readStr()
        const hasScope = readU8() !== 0
        const scope = readU32()
        ops[i] = {
          op: 'removeClass',
          id,
          value,
          ...(hasScope ? { scope } : {}),
        }
        break
      }
      case TSNO_OP.SetClassAlias:
        ops[i] = { op: 'setClassAlias', id: readStr(), name: readStr(), targets: readStrList() }
        break
      case TSNO_OP.SetDataset:
        ops[i] = { op: 'setDataset', id: readStr(), name: readStr(), value: readTypedValue() }
        break
      case TSNO_OP.SetSlot:
        ops[i] = { op: 'setSlot', id: readStr(), value: readStr() }
        break
      case TSNO_OP.SetSlotName:
        ops[i] = { op: 'setSlotName', id: readStr(), value: readStr() }
        break
      case TSNO_OP.SetSlotElement:
        ops[i] = { op: 'setSlotElement', id: readStr(), value: readOptStr() ?? null }
        break
      case TSNO_OP.SetInheritSlots:
        ops[i] = { op: 'setInheritSlots', id: readStr() }
        break
      case TSNO_OP.SetListenerStats:
        ops[i] = {
          op: 'setListenerStats',
          id: readStr(),
          event: readStr(),
          capture: readU8() !== 0,
          mutLevel: readU8(),
        }
        break
      case TSNO_OP.AddWxsBinding: {
        const id = readStr()
        const event = readStr()
        const moduleId = readStr()
        const flags = readU8()
        const exportPath = readStrList()
        ops[i] = {
          op: 'addWxsBinding',
          id,
          event,
          moduleId,
          catch: Boolean(flags & (1 << 0)),
          capture: Boolean(flags & (1 << 1)),
          mutated: Boolean(flags & (1 << 2)),
          exportPath,
        }
        break
      }
      case TSNO_OP.RemoveWxsBinding:
        ops[i] = {
          op: 'removeWxsBinding',
          id: readStr(),
          event: readStr(),
          capture: readU8() !== 0,
        }
        break
      case TSNO_OP.SetModelBindingStat:
        ops[i] = {
          op: 'setModelBindingStat',
          id: readStr(),
          attribute: readStr(),
          enabled: readU8() !== 0,
        }
        break
      default:
        throw new Error(`TSNO unknown opcode: 0x${opcode.toString(16)}`)
    }
  }

  return ops
}
