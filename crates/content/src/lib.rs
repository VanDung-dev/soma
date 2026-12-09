pub mod data;
pub mod lessons;
pub mod model_archive;

#[cfg(target_arch = "wasm32")]
mod bindings;

#[cfg(target_arch = "wasm32")]
mod lesson_bindings;

#[cfg(target_arch = "wasm32")]
mod model_archive_bindings;

#[cfg(target_arch = "wasm32")]
pub use bindings::*;
