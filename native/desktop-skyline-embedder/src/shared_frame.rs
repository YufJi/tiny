//! Double-buffered ping-pong RGBA8888 shared frame buffer (ADR-0036 Phase 4).
//!
//! Written by Flutter's Raster thread (`surface_present_callback`) and copied into
//! Electron Renderer's V8-sandbox-safe `Uint8Array` via `copy_latest_frame`.
//! Optionally backed by a shared file so Electron's `utilityProcess` and sandboxed
//! Renderer process can share pixels with zero IPC payload serialization.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

pub const SHARED_FRAME_MAGIC: [u8; 4] = *b"TSFM";
pub const SHARED_FRAME_VERSION: u32 = 1;
pub const SHARED_FRAME_HEADER_BYTES: usize = 24;

/// Decoded snapshot metadata returned by `copy_latest_frame`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameCopyResult {
    pub frame_id: u32,
    pub width: u32,
    pub height: u32,
    pub bytes_written: usize,
    pub updated: bool,
}

/// Lock-free double-buffered RGBA8888 frame transport.
pub struct SharedFrameBuffer {
    capacity_bytes_per_slot: usize,
    frame_id: AtomicU32,
    active_slot: AtomicU32,
    width: AtomicU32,
    height: AtomicU32,
    // Two pre-allocated pixel slots guarded by ping-pong slot alternation.
    slots: [std::sync::Mutex<Vec<u8>>; 2],
    backing_path: Option<PathBuf>,
    backing_file: std::sync::Mutex<Option<File>>,
}

impl SharedFrameBuffer {
    pub fn new(max_width: u32, max_height: u32, backing_path: Option<PathBuf>) -> Self {
        let mut cap = (max_width.max(1) as usize)
            .saturating_mul(max_height.max(1) as usize)
            .saturating_mul(4);
        if let Some(path) = &backing_path {
            if let Ok(meta) = std::fs::metadata(path) {
                let len = meta.len() as usize;
                if len > SHARED_FRAME_HEADER_BYTES {
                    let existing_slot = (len - SHARED_FRAME_HEADER_BYTES) / 2;
                    if existing_slot > cap {
                        cap = existing_slot;
                    }
                }
            }
        }
        let buf = Self {
            capacity_bytes_per_slot: cap,
            frame_id: AtomicU32::new(0),
            active_slot: AtomicU32::new(0),
            width: AtomicU32::new(0),
            height: AtomicU32::new(0),
            slots: [
                std::sync::Mutex::new(vec![0u8; cap]),
                std::sync::Mutex::new(vec![0u8; cap]),
            ],
            backing_path,
            backing_file: std::sync::Mutex::new(None),
        };
        if let Some(path) = &buf.backing_path {
            if let Ok(file) = buf.init_backing_file(path) {
                if let Ok(mut guard) = buf.backing_file.lock() {
                    *guard = Some(file);
                }
            }
        }
        buf
    }

    pub fn backing_path(&self) -> Option<&Path> {
        self.backing_path.as_deref()
    }

    pub fn current_frame_id(&self) -> u32 {
        self.frame_id.load(Ordering::Acquire)
    }

    /// Write one rasterized frame (handles arbitrary `row_bytes >= width * 4` stride).
    pub fn publish_rgba(&self, src: &[u8], width: u32, height: u32, row_bytes: usize) -> u32 {
        let w = width as usize;
        let h = height as usize;
        let tight_row = w.saturating_mul(4);
        let needed = tight_row.saturating_mul(h);
        if needed == 0 || row_bytes < tight_row || src.len() < row_bytes.saturating_mul(h) {
            return self.current_frame_id();
        }

        let current_slot = self.active_slot.load(Ordering::Acquire) as usize & 1;
        let write_slot = 1 - current_slot;

        if let Ok(mut dst) = self.slots[write_slot].lock() {
            if dst.len() < needed {
                dst.resize(needed, 0);
            }
            if row_bytes == tight_row {
                dst[..needed].copy_from_slice(&src[..needed]);
            } else {
                for y in 0..h {
                    let src_off = y * row_bytes;
                    let dst_off = y * tight_row;
                    dst[dst_off..dst_off + tight_row]
                        .copy_from_slice(&src[src_off..src_off + tight_row]);
                }
            }
            if let Some(path) = &self.backing_path {
                let _ = self.sync_backing_file(path, write_slot as u32, width, height, &dst[..needed]);
            }
        }

        self.width.store(width, Ordering::Release);
        self.height.store(height, Ordering::Release);
        self.active_slot.store(write_slot as u32, Ordering::Release);
        self.frame_id.fetch_add(1, Ordering::AcqRel) + 1
    }

    /// Copy the latest published RGBA frame into `dst` if `frame_id != last_frame_id`.
    pub fn copy_latest_frame(&self, last_frame_id: u32, dst: &mut [u8]) -> FrameCopyResult {
        let fid = self.frame_id.load(Ordering::Acquire);
        let w = self.width.load(Ordering::Acquire);
        let h = self.height.load(Ordering::Acquire);
        if fid == 0 || fid == last_frame_id {
            return FrameCopyResult {
                frame_id: fid,
                width: w,
                height: h,
                bytes_written: 0,
                updated: false,
            };
        }
        let slot_idx = self.active_slot.load(Ordering::Acquire) as usize & 1;
        let needed = (w as usize).saturating_mul(h as usize).saturating_mul(4);
        if let Ok(src) = self.slots[slot_idx].lock() {
            let to_copy = needed.min(src.len()).min(dst.len());
            dst[..to_copy].copy_from_slice(&src[..to_copy]);
            FrameCopyResult {
                frame_id: fid,
                width: w,
                height: h,
                bytes_written: to_copy,
                updated: true,
            }
        } else {
            FrameCopyResult {
                frame_id: fid,
                width: w,
                height: h,
                bytes_written: 0,
                updated: false,
            }
        }
    }

    fn init_backing_file(&self, path: &Path) -> std::io::Result<File> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let total = SHARED_FRAME_HEADER_BYTES + self.capacity_bytes_per_slot * 2;
        let mut f = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(true)
            .open(path)?;
        let header = encode_shared_header(0, 0, 0, 0);
        f.write_all(&header)?;
        f.set_len(total as u64)?;
        Ok(f)
    }

    fn sync_backing_file(
        &self,
        path: &Path,
        write_slot: u32,
        width: u32,
        height: u32,
        pixels: &[u8],
    ) -> std::io::Result<()> {
        let mut guard = self.backing_file.lock().map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::Other, "backing_file mutex poisoned")
        })?;
        if guard.is_none() {
            *guard = Some(OpenOptions::new().read(true).write(true).open(path)?);
        }
        let f = guard.as_mut().unwrap();
        let slot_stride = self.capacity_bytes_per_slot.max(pixels.len());
        let pixel_off = SHARED_FRAME_HEADER_BYTES + (write_slot as usize) * slot_stride;
        f.seek(SeekFrom::Start(pixel_off as u64))?;
        f.write_all(pixels)?;
        let next_id = self.frame_id.load(Ordering::Acquire).saturating_add(1);
        let header = encode_shared_header(next_id, write_slot, width, height);
        f.seek(SeekFrom::Start(0))?;
        f.write_all(&header)?;
        Ok(())
    }
}

pub fn encode_shared_header(
    frame_id: u32,
    active_slot: u32,
    width: u32,
    height: u32,
) -> [u8; SHARED_FRAME_HEADER_BYTES] {
    let mut out = [0u8; SHARED_FRAME_HEADER_BYTES];
    out[0..4].copy_from_slice(&SHARED_FRAME_MAGIC);
    out[4..8].copy_from_slice(&SHARED_FRAME_VERSION.to_le_bytes());
    out[8..12].copy_from_slice(&frame_id.to_le_bytes());
    out[12..16].copy_from_slice(&active_slot.to_le_bytes());
    out[16..20].copy_from_slice(&width.to_le_bytes());
    out[20..24].copy_from_slice(&height.to_le_bytes());
    out
}

/// Reader utility matching Electron preload's cross-process frame reader.
pub fn read_backing_file_frame(
    path: &Path,
    slot_capacity: usize,
) -> std::io::Result<(u32, u32, u32, Vec<u8>)> {
    let mut f = File::open(path)?;
    let mut hdr = [0u8; SHARED_FRAME_HEADER_BYTES];
    f.read_exact(&mut hdr)?;
    if hdr[0..4] != SHARED_FRAME_MAGIC {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "invalid TSFM header",
        ));
    }
    let frame_id = u32::from_le_bytes([hdr[8], hdr[9], hdr[10], hdr[11]]);
    let active_slot = u32::from_le_bytes([hdr[12], hdr[13], hdr[14], hdr[15]]);
    let width = u32::from_le_bytes([hdr[16], hdr[17], hdr[18], hdr[19]]);
    let height = u32::from_le_bytes([hdr[20], hdr[21], hdr[22], hdr[23]]);
    let pixel_len = (width as usize).saturating_mul(height as usize).saturating_mul(4);
    let slot_stride = slot_capacity.max(pixel_len);
    let off = SHARED_FRAME_HEADER_BYTES + (active_slot as usize & 1) * slot_stride;
    f.seek(SeekFrom::Start(off as u64))?;
    let mut pixels = vec![0u8; pixel_len];
    f.read_exact(&mut pixels)?;
    Ok((frame_id, width, height, pixels))
}
