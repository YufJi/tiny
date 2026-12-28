import { describe, expect, it } from 'vitest'
import {
  decodeTsno,
  encodeTsno,
  TSNO_FLAG_COMPOSED,
  type NodeOperation,
} from '../src/tree-protocol/protocol'

describe('TSNO v1 binary NodeOperation codec (ADR-0037 Phase 2)', () => {
  it('matches Rust native/skyline-core golden byte vector bit-for-bit', () => {
    const ops: NodeOperation[] = [
      { op: 'createElement', id: 'n1', tag: 'view', stylingName: 'view' },
      { op: 'setRoot', id: 'n1' },
      { op: 'setAttribute', id: 'n1', name: 'count', value: 42 },
      { op: 'addClass', id: 'n1', value: 'card', scope: 2 },
    ]
    const encoded = encodeTsno(ops, TSNO_FLAG_COMPOSED)
    const expected = new Uint8Array([
      // Header: magic="TSNO", version=1, flags=1, op_count=4, string_table_off=70 (0x46)
      0x54, 0x53, 0x4e, 0x4f, 0x01, 0x00, 0x01, 0x00, 0x04, 0x00, 0x00, 0x00, 0x46, 0x00, 0x00,
      0x00,
      // Op 0: CreateElement
      0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      // Op 1: SetRoot
      0x06, 0x00, 0x00, 0x00, 0x00,
      // Op 2: SetAttribute
      0x20, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x04, 0x2a, 0x00, 0x00, 0x00,
      // Op 3: AddClass
      0x28, 0x00, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x02, 0x00, 0x00, 0x00,
      // String table
      0x04, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x6e, 0x31, 0x04, 0x00, 0x00, 0x00, 0x76,
      0x69, 0x65, 0x77, 0x05, 0x00, 0x00, 0x00, 0x63, 0x6f, 0x75, 0x6e, 0x74, 0x04, 0x00, 0x00,
      0x00, 0x63, 0x61, 0x72, 0x64,
    ])
    expect(Array.from(encoded)).toEqual(Array.from(expected))
    expect(decodeTsno(encoded)).toEqual(ops)
  })

  it('round-trips every NodeOperation variant including UTF-8 and typed values', () => {
    const ops: NodeOperation[] = [
      { op: 'createElement', id: 'e1', tag: 'view', stylingName: 'tiny-view', scopes: ['s1'], scopeChain: ['s0', 's1'] },
      { op: 'createText', id: 't1', text: '你好 Tiny 🚀' },
      {
        op: 'createComponent',
        id: 'c1',
        shadowId: 'sh1',
        tag: 'comp-card',
        external: true,
        virtualHost: true,
        styleScope: 'sc1',
        extraStyleScope: null,
        externalClasses: ['ext-cls'],
        slotMode: 2,
        writeIdToDOM: true,
        scopes: ['sc1'],
        scopeChain: ['sc0', 'sc1'],
      },
      { op: 'createVirtual', id: 'v1', name: 'block', scopes: ['s1'] },
      { op: 'createFragment', id: 'f1' },
      { op: 'setRoot', id: 'e1' },
      { op: 'setComponentPath', id: 'c1', path: 'components/card/index' },
      { op: 'appendChild', parent: 'e1', child: 't1' },
      { op: 'insertBefore', parent: 'e1', child: 'c1', before: 't1' },
      { op: 'insertBefore', parent: 'e1', child: 'v1', before: null },
      { op: 'removeChild', parent: 'e1', child: 'v1' },
      { op: 'replaceChild', parent: 'e1', child: 'f1', oldChild: 'c1' },
      { op: 'spliceChildren', parent: 'e1', before: 't1', deleteCount: 1, children: ['c1', 'v1'] },
      { op: 'release', id: 'f1' },
      { op: 'setAttribute', id: 'e1', name: 'boolT', value: true },
      { op: 'setAttribute', id: 'e1', name: 'boolF', value: false },
      { op: 'setAttribute', id: 'e1', name: 'numI', value: -123 },
      { op: 'setAttribute', id: 'e1', name: 'numF', value: 3.14159 },
      { op: 'setAttribute', id: 'e1', name: 'str', value: 'hello' },
      { op: 'setAttribute', id: 'e1', name: 'nil', value: null },
      { op: 'setAttribute', id: 'e1', name: 'obj', value: { nested: [1, 'a'] } },
      { op: 'removeAttribute', id: 'e1', name: 'obj' },
      { op: 'setText', id: 't1', text: 'updated' },
      { op: 'setId', id: 'e1', value: 'hero' },
      { op: 'setStyle', id: 'e1', value: 'color: red;' },
      { op: 'setAnimatedStyle', id: 'e1', value: 'opacity: 0.5;' },
      { op: 'clearAnimatedStyle', id: 'e1', properties: ['opacity'] },
      { op: 'clearAnimatedStyle', id: 'e1' },
      { op: 'setStyleScope', id: 'e1', styleScope: 3, extraStyleScope: 1, hostStyleScope: 2 },
      { op: 'addClass', id: 'e1', value: 'active', scope: 3 },
      { op: 'removeClass', id: 'e1', value: 'active' },
      { op: 'setClassAlias', id: 'c1', name: 'ext-cls', targets: ['real-a', 'real-b'] },
      { op: 'setDataset', id: 'e1', name: 'meta', value: { id: 7 } },
      { op: 'setSlot', id: 't1', value: 'header' },
      { op: 'setSlotName', id: 'v1', value: 'header' },
      { op: 'setSlotElement', id: 'c1', value: 'v1' },
      { op: 'setSlotElement', id: 'c1', value: null },
      { op: 'setInheritSlots', id: 'c1' },
      { op: 'setListenerStats', id: 'e1', event: 'tap', capture: true, mutLevel: 2 },
      {
        op: 'addWxsBinding',
        id: 'e1',
        event: 'touchmove',
        moduleId: 'm1',
        exportPath: ['handler', 'onMove'],
        catch: true,
        capture: false,
        mutated: true,
      },
      { op: 'removeWxsBinding', id: 'e1', event: 'touchmove', capture: false },
      { op: 'setModelBindingStat', id: 'e1', attribute: 'value', enabled: true },
    ]

    const encoded = encodeTsno(ops)
    expect(encoded.byteLength).toBe(encoded.buffer.byteLength)
    expect(decodeTsno(encoded)).toEqual(ops)
  })
})
