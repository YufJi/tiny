import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  SHARED_FRAME_HEADER_BYTES,
  decodeSharedFrameHeader,
  encodeSharedFrameHeader,
  type SharedFrameHeader,
} from '../shared/protocol.js'

/**
 * Owns the double-buffered `"TSFM"` shared memory file with a persistent file
 * descriptor so 60Hz header polls and frame writes avoid per-frame `open`/`close`.
 */
export class SharedFrameStore {
  readonly shmPath: string
  readonly slotCapacityBytes: number
  private fd: number | null = null
  private readonly headerBuf = new Uint8Array(SHARED_FRAME_HEADER_BYTES)

  constructor(options: { shmDir?: string; maxWidth?: number; maxHeight?: number } = {}) {
    const dir = options.shmDir ?? path.join(os.tmpdir(), 'tiny-devtool-desktop')
    fs.mkdirSync(dir, { recursive: true })
    const maxW = options.maxWidth ?? 1200
    const maxH = options.maxHeight ?? 2400
    this.slotCapacityBytes = maxW * maxH * 4
    this.shmPath = path.join(dir, `skyline-shm-${process.pid}-${Date.now()}.bin`)

    this.fd = fs.openSync(this.shmPath, 'w+')
    const header = encodeSharedFrameHeader({
      version: 1,
      frameId: 0,
      activeSlot: 0,
      width: 0,
      height: 0,
    })
    fs.writeSync(this.fd, header, 0, header.byteLength, 0)
    fs.ftruncateSync(this.fd, SHARED_FRAME_HEADER_BYTES + this.slotCapacityBytes * 2)
  }

  readHeader(): SharedFrameHeader | null {
    if (this.fd === null) return null
    try {
      const n = fs.readSync(this.fd, this.headerBuf, 0, SHARED_FRAME_HEADER_BYTES, 0)
      if (n < SHARED_FRAME_HEADER_BYTES) return null
      return decodeSharedFrameHeader(this.headerBuf)
    } catch {
      return null
    }
  }

  writeFrame(
    rgba: Uint8Array,
    width: number,
    height: number,
    writeSlot: number,
    nextFrameId: number,
  ): boolean {
    if (this.fd === null) return false
    const expected = width * height * 4
    if (expected <= 0 || rgba.byteLength < expected || expected > this.slotCapacityBytes) {
      return false
    }
    const pixelOffset = SHARED_FRAME_HEADER_BYTES + writeSlot * this.slotCapacityBytes
    const header = encodeSharedFrameHeader({
      version: 1,
      frameId: nextFrameId,
      activeSlot: writeSlot,
      width,
      height,
    })
    fs.writeSync(this.fd, rgba, 0, expected, pixelOffset)
    fs.writeSync(this.fd, header, 0, header.byteLength, 0)
    return true
  }

  dispose(): void {
    if (this.fd !== null) {
      try {
        fs.closeSync(this.fd)
      } catch {
        // Ignore close errors during teardown.
      }
      this.fd = null
    }
    try {
      if (fs.existsSync(this.shmPath)) fs.unlinkSync(this.shmPath)
    } catch {
      // Ignore cleanup race.
    }
  }
}
