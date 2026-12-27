//! Safe RAII wrapper around raw `float-pigment-forest::NodePtr` handles.

use float_pigment_forest::{ChildOperation, Node as ForestNode, NodePtr};

/// Safe RAII owner for a heap-allocated `float-pigment-forest::Node`.
pub(crate) struct ForestHandle {
    ptr: NodePtr,
}

// SAFETY: Every `ForestHandle` is owned exclusively by one `SkylinePage` and never shared
// across pages, so moving a `SkylinePage` inside a `Mutex` (e.g. UniFFI on iOS) is sound.
unsafe impl Send for ForestHandle {}

impl ForestHandle {
    pub(crate) fn new() -> Self {
        Self {
            ptr: ForestNode::new_ptr(),
        }
    }

    pub(crate) fn as_ref(&self) -> &ForestNode {
        unsafe { &*self.ptr }
    }

    pub(crate) fn ptr(&self) -> NodePtr {
        self.ptr
    }
}

impl Drop for ForestHandle {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            unsafe {
                let node = &*self.ptr;
                if let Some(parent_ptr) = node.parent_ptr() {
                    (*parent_ptr).remove_child(self.ptr);
                }
                node.remove_all_children();
                node.set_measure_func(None);
                drop(Box::from_raw(self.ptr));
            }
            self.ptr = std::ptr::null_mut();
        }
    }
}
