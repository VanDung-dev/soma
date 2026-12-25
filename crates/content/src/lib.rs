pub mod data;
mod hierarchy;
pub mod lessons;
mod metadata;
pub mod model_archive;
mod terminology;
mod views;

#[cfg(target_arch = "wasm32")]
mod bindings;

#[cfg(target_arch = "wasm32")]
mod lesson_bindings;

#[cfg(target_arch = "wasm32")]
mod model_archive_bindings;

#[cfg(target_arch = "wasm32")]
pub use bindings::*;
