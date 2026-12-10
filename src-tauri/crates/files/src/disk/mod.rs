//! The app's model of the disk: every document read comes with its
//! version, every save is written over the version its tab holds or not
//! at all, and the app's own moves are remembered for saves on their way.
//! The window holds versions; it never compares times.

pub mod caches;
pub mod documents;
pub mod hub;
pub mod moves;
pub mod version;
pub mod volumes;
