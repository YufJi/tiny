#ifndef TINY_DESKTOP_SKYLINE_EMBEDDER_H
#define TINY_DESKTOP_SKYLINE_EMBEDDER_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TINY_DESKTOP_EMBEDDER_OK 0
#define TINY_DESKTOP_EMBEDDER_ERR_INVALID (-1)
#define TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND (-2)
#define TINY_DESKTOP_EMBEDDER_ERR_LOAD (-3)
#define TINY_DESKTOP_EMBEDDER_ERR_ENGINE (-4)

/* Create a desktop Skyline session owning one `tiny-skyline-ffi` window +
   one double-buffered RGBA8888 SharedFrameBuffer. If `engine_lib_path` is
   non-empty, dynamically loads `libflutter_engine` and starts `skylineLiveMain`
   in `kSoftware` offscreen rendering mode. */
uint32_t tiny_desktop_embedder_create(float width,
                                      float height,
                                      float dpr,
                                      const char* shm_backing_path,
                                      const char* engine_lib_path,
                                      const char* flutter_assets_path,
                                      const char* icu_data_path);

int32_t tiny_desktop_embedder_destroy(uint32_t session_id);
uint32_t tiny_desktop_embedder_window_id(uint32_t session_id);

int32_t tiny_desktop_embedder_resize(uint32_t session_id,
                                     float width,
                                     float height,
                                     float dpr);

/* phase: 0=cancel, 1=up, 2=down, 3=move, 4=add, 5=remove, 6=hover
   signal_kind: 0=none, 1=scroll */
int32_t tiny_desktop_embedder_send_pointer(uint32_t session_id,
                                           uint32_t phase,
                                           double x,
                                           double y,
                                           double scroll_dx,
                                           double scroll_dy,
                                           uint32_t signal_kind,
                                           uint64_t timestamp_us);

/* Forward a `flutter/textinput` JSON platform message from Electron's 1x1 IME shim. */
int32_t tiny_desktop_embedder_send_text_input(uint32_t session_id,
                                              const uint8_t* json_ptr,
                                              size_t json_len);

/* Copy the newest RGBA8888 frame if frame_id != last_frame_id.
   Returns 1 when a new frame was copied, 0 when unchanged, or negative error code. */
int32_t tiny_desktop_embedder_copy_latest_frame(uint32_t session_id,
                                                uint32_t last_frame_id,
                                                uint8_t* out_rgba,
                                                size_t capacity,
                                                uint32_t* out_width,
                                                uint32_t* out_height,
                                                uint32_t* out_frame_id);

#ifdef __cplusplus
}
#endif

#endif /* TINY_DESKTOP_SKYLINE_EMBEDDER_H */
