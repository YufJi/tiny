#ifndef TINY_SKYLINE_FFI_H
#define TINY_SKYLINE_FFI_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TINY_SKYLINE_FFI_ABI_VERSION 1u

#define TINY_SKYLINE_OK 0
#define TINY_SKYLINE_ERR_INVALID_ARG (-1)
#define TINY_SKYLINE_ERR_NOT_FOUND (-2)
#define TINY_SKYLINE_ERR_ABI_MISMATCH (-3)
#define TINY_SKYLINE_ERR_DECODE (-4)
#define TINY_SKYLINE_ERR_LOCK (-5)

/* Canonical event_kind values passed to tiny_skyline_dispatch_event */
#define TINY_SKYLINE_EVT_POINTER_DOWN 1u
#define TINY_SKYLINE_EVT_POINTER_MOVE 2u
#define TINY_SKYLINE_EVT_POINTER_UP 3u
#define TINY_SKYLINE_EVT_POINTER_CANCEL 4u
#define TINY_SKYLINE_EVT_TAP 5u
#define TINY_SKYLINE_EVT_SCROLL 6u
#define TINY_SKYLINE_EVT_INPUT_CHANGE 7u
#define TINY_SKYLINE_EVT_INPUT_FOCUS 8u
#define TINY_SKYLINE_EVT_INPUT_BLUR 9u
#define TINY_SKYLINE_EVT_IMAGE_LOAD 10u
#define TINY_SKYLINE_EVT_IMAGE_ERROR 11u
#define TINY_SKYLINE_EVT_ENGINE_READY 12u
#define TINY_SKYLINE_EVT_SLIVER_MOUNT 13u
#define TINY_SKYLINE_EVT_SLIVER_UNMOUNT 14u
#define TINY_SKYLINE_EVT_NAVIGATE_BACK 15u
#define TINY_SKYLINE_EVT_SWIPER_CHANGE 16u
#define TINY_SKYLINE_EVT_SHEET_SIZE_CHANGE 17u
#define TINY_SKYLINE_EVT_REFRESHER_REFRESH 18u
#define TINY_SKYLINE_EVT_SNAPSHOT_READY 19u
#define TINY_SKYLINE_EVT_REFRESHER_PULLING 20u
#define TINY_SKYLINE_EVT_REFRESHER_RESTORE 21u
#define TINY_SKYLINE_EVT_REFRESHER_ABORT 22u
#define TINY_SKYLINE_EVT_SCROLL_START 23u
#define TINY_SKYLINE_EVT_SCROLL_END 24u
#define TINY_SKYLINE_EVT_DRAG_START 25u
#define TINY_SKYLINE_EVT_DRAGGING 26u
#define TINY_SKYLINE_EVT_DRAG_END 27u
#define TINY_SKYLINE_EVT_INPUT_CONFIRM 28u
#define TINY_SKYLINE_EVT_PAGE_SCROLL 29u
#define TINY_SKYLINE_EVT_PAGE_REACH_BOTTOM 30u
#define TINY_SKYLINE_EVT_PAGE_PULL_DOWN_REFRESH 31u
#define TINY_SKYLINE_EVT_PAGE_SCROLL_DONE 32u

typedef struct SkylineDartFfiTable {
  uint32_t abi_version;
  void (*apply_render_ops)(uint32_t window_id,
                           uint32_t page_id,
                           const uint8_t* ptr,
                           size_t len);
  void (*measure_text)(uint32_t window_id,
                       uint32_t page_id,
                       uint32_t node_id,
                       float max_width,
                       float max_height,
                       float* out_width,
                       float* out_height,
                       float* out_baseline);
  void (*push_page_route)(uint32_t window_id,
                          uint32_t page_id,
                          const uint8_t* config_ptr,
                          size_t config_len);
  void (*pop_page_route)(uint32_t window_id, uint32_t delta, uint8_t animated);
  void (*set_inspector_highlight)(uint32_t window_id,
                                  uint32_t page_id,
                                  uint32_t node_id,
                                  uint8_t visible);
  void (*take_snapshot)(uint32_t window_id,
                        uint32_t page_id,
                        uint32_t node_id,
                        uint64_t request_id);
  void (*schedule_frame)(uint32_t window_id);
} SkylineDartFfiTable;

typedef struct SkylineLayoutRect {
  uint32_t node_id;
  float left;
  float top;
  float width;
  float height;
} SkylineLayoutRect;

typedef void (*SkylineHostEventCallback)(uint32_t window_id,
                                         uint32_t page_id,
                                         uint32_t node_id,
                                         uint32_t event_kind,
                                         const uint8_t* payload_ptr,
                                         size_t payload_len,
                                         void* user_data);

/* UI-thread Worklet JS evaluator callback (e.g., iOS JSCore / Desktop JS VM).
   Writes UTF-8 JSON style object into `*out_ptr`/`*out_len` allocated via `tiny_skyline_alloc_zeroed`. */
typedef int32_t (*SkylineWorkletEvalCallback)(uint64_t worklet_hash,
                                              const uint8_t* code_ptr,
                                              size_t code_len,
                                              const uint8_t* closure_ptr,
                                              size_t closure_len,
                                              uint8_t** out_ptr,
                                              size_t* out_len,
                                              void* user_data);

uint32_t tiny_skyline_abi_version(void);
uint32_t tiny_skyline_ffi_ensure_linked(void);

uint32_t tiny_skyline_window_create(float width, float height, float dpr);
int32_t tiny_skyline_window_destroy(uint32_t window_id);
uint32_t tiny_skyline_latest_window_id(void);
int32_t tiny_skyline_register_dart_table(uint32_t window_id,
                                         const SkylineDartFfiTable* table);
int32_t tiny_skyline_unregister_dart_table(uint32_t window_id);
int32_t tiny_skyline_register_host_event_callback(uint32_t window_id,
                                                  SkylineHostEventCallback callback,
                                                  void* user_data);

int32_t tiny_skyline_page_create(uint32_t window_id,
                                 uint32_t page_id,
                                 float width,
                                 float height,
                                 float dpr);
int32_t tiny_skyline_page_destroy(uint32_t window_id, uint32_t page_id);
int32_t tiny_skyline_window_push_page_route(uint32_t window_id,
                                            uint32_t page_id,
                                            const uint8_t* config_ptr,
                                            size_t config_len);
int32_t tiny_skyline_window_pop_page_route(uint32_t window_id,
                                           uint32_t delta,
                                           uint8_t animated);
int32_t tiny_skyline_page_set_viewport(uint32_t window_id,
                                       uint32_t page_id,
                                       float width,
                                       float height,
                                       float dpr);
int32_t tiny_skyline_page_set_scroll_top(uint32_t window_id,
                                         uint32_t page_id,
                                         float scroll_top);

uint32_t tiny_skyline_page_gesture_axes_at(uint32_t window_id,
                                           uint32_t page_id,
                                           float x,
                                           float y);
int32_t tiny_skyline_page_set_feature_flags_json(uint32_t window_id,
                                                 uint32_t page_id,
                                                 const uint8_t* json_ptr,
                                                 size_t json_len);
int32_t tiny_skyline_page_clear_style_sheets(uint32_t window_id, uint32_t page_id);
int32_t tiny_skyline_page_append_source_stylesheet(uint32_t window_id,
                                                   uint32_t page_id,
                                                   const uint8_t* path_ptr,
                                                   size_t path_len,
                                                   const uint8_t* content_ptr,
                                                   size_t content_len,
                                                   uint32_t scope_id);
int32_t tiny_skyline_page_append_bincode_stylesheet(uint32_t window_id,
                                                    uint32_t page_id,
                                                    const uint8_t* path_ptr,
                                                    size_t path_len,
                                                    const uint8_t* bytes_ptr,
                                                    size_t bytes_len,
                                                    uint32_t scope_id);
int32_t tiny_skyline_page_apply_ops_binary(uint32_t window_id,
                                           uint32_t page_id,
                                           const uint8_t* tsno_ptr,
                                           size_t tsno_len);
int32_t tiny_skyline_page_play_animation_json(uint32_t window_id,
                                              uint32_t page_id,
                                              const uint8_t* json_ptr,
                                              size_t json_len);
int32_t tiny_skyline_page_clear_animation_json(uint32_t window_id,
                                               uint32_t page_id,
                                               const uint8_t* json_ptr,
                                               size_t json_len);
int32_t tiny_skyline_page_enqueue_render_ops(uint32_t window_id,
                                             uint32_t page_id,
                                             const uint8_t* ops_ptr,
                                             size_t ops_len);
int32_t tiny_skyline_page_set_hover_active(uint32_t window_id,
                                           uint32_t page_id,
                                           const uint8_t* id_ptr,
                                           size_t id_len,
                                           uint8_t active);
int32_t tiny_skyline_page_set_image_metrics(uint32_t window_id,
                                            uint32_t page_id,
                                            uint32_t node_id,
                                            float natural_width,
                                            float natural_height);
int32_t tiny_skyline_page_set_image_metrics_by_str(uint32_t window_id,
                                                   uint32_t page_id,
                                                   const uint8_t* id_ptr,
                                                   size_t id_len,
                                                   float natural_width,
                                                   float natural_height);
int32_t tiny_skyline_page_scroll_node_to(uint32_t window_id,
                                         uint32_t page_id,
                                         uint32_t node_id,
                                         float scroll_left,
                                         float scroll_top,
                                         uint8_t** out_json_ptr,
                                         size_t* out_json_len);
int32_t tiny_skyline_page_scroll_node_by_str(uint32_t window_id,
                                             uint32_t page_id,
                                             const uint8_t* id_ptr,
                                             size_t id_len,
                                             float delta_x,
                                             float delta_y,
                                             uint8_t** out_json_ptr,
                                             size_t* out_json_len);
int32_t tiny_skyline_page_set_input_focused(uint32_t window_id,
                                            uint32_t page_id,
                                            uint32_t node_id);
int32_t tiny_skyline_page_set_input_value(uint32_t window_id,
                                          uint32_t page_id,
                                          uint32_t node_id,
                                          const uint8_t* val_ptr,
                                          size_t val_len);
int32_t tiny_skyline_page_set_texture_id(uint32_t window_id,
                                         uint32_t page_id,
                                         const uint8_t* id_ptr,
                                         size_t id_len,
                                         int64_t texture_id);

uint32_t tiny_skyline_page_root_node_id(uint32_t window_id, uint32_t page_id);
int32_t tiny_skyline_page_node_string_id(uint32_t window_id,
                                         uint32_t page_id,
                                         uint32_t node_id,
                                         uint8_t** out_ptr,
                                         size_t* out_len);
int32_t tiny_skyline_page_hit_test_json(uint32_t window_id,
                                        uint32_t page_id,
                                        float x,
                                        float y,
                                        uint8_t** out_ptr,
                                        size_t* out_len);
int32_t tiny_skyline_page_measure_json(uint32_t window_id,
                                       uint32_t page_id,
                                       const uint8_t* ids_json_ptr,
                                       size_t ids_json_len,
                                       uint8_t** out_ptr,
                                       size_t* out_len);
int32_t tiny_skyline_page_get_computed_style_json(uint32_t window_id,
                                                  uint32_t page_id,
                                                  const uint8_t* id_ptr,
                                                  size_t id_len,
                                                  const uint8_t* props_json_ptr,
                                                  size_t props_json_len,
                                                  uint8_t** out_ptr,
                                                  size_t* out_len);
int32_t tiny_skyline_page_inspect_tree_json(uint32_t window_id,
                                            uint32_t page_id,
                                            uint8_t** out_ptr,
                                            size_t* out_len);
int32_t tiny_skyline_page_hover_config_json(uint32_t window_id,
                                            uint32_t page_id,
                                            const uint8_t* id_ptr,
                                            size_t id_len,
                                            uint8_t** out_ptr,
                                            size_t* out_len);

int32_t tiny_skyline_begin_frame(uint32_t window_id, uint64_t timestamp_us);

int32_t tiny_skyline_calculate_layout(uint32_t window_id,
                                      uint32_t page_id,
                                      uint32_t root_node_id,
                                      float avail_width,
                                      float avail_height,
                                      SkylineLayoutRect* out_rects,
                                      size_t capacity);

int32_t tiny_skyline_dispatch_event(uint32_t window_id,
                                    uint32_t page_id,
                                    uint32_t node_id,
                                    uint32_t event_kind,
                                    const uint8_t* payload_ptr,
                                    size_t payload_len);

int32_t tiny_skyline_mount_sliver_child(uint32_t window_id,
                                        uint32_t page_id,
                                        uint32_t container_id,
                                        uint32_t index);

int32_t tiny_skyline_unmount_sliver_child(uint32_t window_id,
                                          uint32_t page_id,
                                          uint32_t container_id,
                                          uint32_t index);

int32_t tiny_skyline_compile_css_bincode(const uint8_t* path_ptr,
                                         size_t path_len,
                                         const uint8_t* src_ptr,
                                         size_t src_len,
                                         uint8_t global_scope,
                                         uint8_t** out_ptr,
                                         size_t* out_len);

void tiny_skyline_free_buffer(uint8_t* ptr, size_t len);
uint8_t* tiny_skyline_alloc_zeroed(size_t len);

/* UI-thread Worklet reactive & animation C ABI */
int32_t tiny_skyline_worklet_register_eval_callback(uint32_t window_id,
                                                    SkylineWorkletEvalCallback callback,
                                                    void* user_data);
uint32_t tiny_skyline_worklet_create_shared(uint32_t window_id,
                                            const uint8_t* initial_json_ptr,
                                            size_t initial_json_len);
int32_t tiny_skyline_worklet_get_shared_json(uint32_t window_id,
                                             uint32_t shared_id,
                                             uint8_t** out_ptr,
                                             size_t* out_len);
int32_t tiny_skyline_worklet_set_shared_json(uint32_t window_id,
                                             uint32_t shared_id,
                                             const uint8_t* value_json_ptr,
                                             size_t value_json_len);
int32_t tiny_skyline_worklet_start_animation_json(uint32_t window_id,
                                                  uint32_t shared_id,
                                                  const uint8_t* spec_json_ptr,
                                                  size_t spec_json_len);
int32_t tiny_skyline_worklet_cancel_animation(uint32_t window_id, uint32_t shared_id);
uint32_t tiny_skyline_worklet_register_mapper(uint32_t window_id,
                                              uint32_t page_id,
                                              const uint8_t* node_str_id_ptr,
                                              size_t node_str_id_len,
                                              const uint32_t* deps_ptr,
                                              size_t deps_len,
                                              uint64_t worklet_hash,
                                              const uint8_t* as_string_ptr,
                                              size_t as_string_len,
                                              const uint8_t* closure_json_ptr,
                                              size_t closure_json_len);
int32_t tiny_skyline_worklet_unregister_mapper(uint32_t window_id, uint32_t mapper_id);
int32_t tiny_skyline_worklet_register_event_binding(uint32_t window_id,
                                                    uint32_t page_id,
                                                    const uint8_t* node_str_id_ptr,
                                                    size_t node_str_id_len,
                                                    const uint8_t* event_name_ptr,
                                                    size_t event_name_len,
                                                    uint64_t worklet_hash,
                                                    const uint8_t* as_string_ptr,
                                                    size_t as_string_len,
                                                    const uint8_t* closure_json_ptr,
                                                    size_t closure_json_len);
int32_t tiny_skyline_worklet_unregister_event_binding(uint32_t window_id,
                                                      uint32_t page_id,
                                                      const uint8_t* node_str_id_ptr,
                                                      size_t node_str_id_len,
                                                      const uint8_t* event_name_ptr,
                                                      size_t event_name_len);
int32_t tiny_skyline_window_drain_events_json(uint32_t window_id,
                                              uint8_t** out_ptr,
                                              size_t* out_len);
int32_t tiny_skyline_window_drain_sliver_requests_json(uint32_t window_id,
                                                       uint8_t** out_ptr,
                                                       size_t* out_len);
int32_t tiny_skyline_trace_set_enabled(uint32_t window_id, uint8_t enabled);
int32_t tiny_skyline_trace_drain_json(uint32_t window_id,
                                      uint8_t** out_ptr,
                                      size_t* out_len);

#ifdef __cplusplus
}
#endif

#endif /* TINY_SKYLINE_FFI_H */
