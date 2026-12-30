mod format;
mod keyring;
mod reader;
mod seal;

#[cfg(feature = "cli")]
mod bundle;
#[cfg(feature = "cli")]
mod pack;
#[cfg(feature = "cli")]
mod preview;
#[cfg(feature = "cli")]
mod source;

#[cfg(feature = "cli")]
pub use bundle::bundle;
#[cfg(feature = "cli")]
pub use format::{DEFAULT_SHARDS, MAX_SHARDS};
pub use keyring::Library;
#[cfg(feature = "cli")]
pub use pack::{build, build_with_shards};
#[cfg(feature = "cli")]
pub use preview::previews;
pub use reader::ModelInfo;
#[cfg(feature = "cli")]
pub use reader::{measure, verify};
pub use seal::{Sealed, unseal};
