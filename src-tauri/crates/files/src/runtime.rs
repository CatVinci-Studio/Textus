//! Where this crate's background work runs: the app's own async runtime
//! once it has given it (`set`), else the one the caller is on, else one
//! made here (a test that isn't async).

use std::future::Future;
use std::sync::{LazyLock, OnceLock};
use tokio::runtime::{Handle, Runtime};
use tokio::task::JoinHandle;

static GIVEN: OnceLock<Handle> = OnceLock::new();
static OWN: LazyLock<Runtime> = LazyLock::new(|| {
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("a runtime for the files crate")
});

/// The app's runtime, for everything spawned from here on.
pub fn set(handle: Handle) {
    let _ = GIVEN.set(handle);
}

fn handle() -> Handle {
    GIVEN
        .get()
        .cloned()
        .or_else(|| Handle::try_current().ok())
        .unwrap_or_else(|| OWN.handle().clone())
}

pub fn spawn<F>(work: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    handle().spawn(work)
}

pub fn spawn_blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> JoinHandle<T> {
    handle().spawn_blocking(work)
}

/// Waits for `work` from a thread that is not on a runtime (a test, a
/// blocking task).
pub fn block_on<F: Future>(work: F) -> F::Output {
    handle().block_on(work)
}
