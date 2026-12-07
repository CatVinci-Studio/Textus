//! Where a request's live events go: the asking window's channel in the
//! app, a test's own list elsewhere.

use std::sync::Arc;

/// The other end is gone (its window closed): nothing more will be shown.
#[derive(Debug)]
pub struct Closed;

pub struct Sink<T>(Arc<dyn Fn(T) -> bool + Send + Sync>);

impl<T> Clone for Sink<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<T> Sink<T> {
    /// `send` takes each event and says whether it went.
    pub fn new(send: impl Fn(T) -> bool + Send + Sync + 'static) -> Self {
        Self(Arc::new(send))
    }

    pub fn send(&self, event: T) -> Result<(), Closed> {
        if (self.0)(event) {
            Ok(())
        } else {
            Err(Closed)
        }
    }
}
