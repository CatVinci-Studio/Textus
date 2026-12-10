//! Blocking reads of a drive that may stop answering (a share asleep, a VPN
//! dropped), at most one under way per key. A read stuck in the system can't
//! be cancelled: a caller that gives up on it leaves it running, and the next
//! caller for the same key waits on that read instead of starting another.
//! However often the tree asks again, a dead share holds one thread per
//! folder, not one per try.

use std::collections::HashMap;
use std::future::Future;
use std::hash::Hash;
use std::sync::Mutex;
use tokio::sync::watch;

type Answer<T> = Option<Result<T, String>>;

/// The reads under way, by key. Kept in a `static`: a read outlives its
/// callers.
pub struct SlowReads<K, T> {
    flying: Mutex<HashMap<K, watch::Receiver<Answer<T>>>>,
}

impl<K, T> Default for SlowReads<K, T> {
    fn default() -> Self {
        Self {
            flying: Mutex::new(HashMap::new()),
        }
    }
}

/// Takes a read's key off the list when its thread ends, however it ends.
struct Landed<'a, K: Eq + Hash, T> {
    reads: &'a SlowReads<K, T>,
    key: Option<K>,
}

impl<K: Eq + Hash, T> Drop for Landed<'_, K, T> {
    fn drop(&mut self) {
        if let Some(key) = self.key.take() {
            self.reads.flying.lock().unwrap().remove(&key);
        }
    }
}

impl<K, T> SlowReads<K, T>
where
    K: Eq + Hash + Clone + Send + 'static,
    T: Clone + Send + Sync + 'static,
{
    /// `read`'s answer, read on a blocking thread; when a read for `key` is
    /// already under way, that one's answer, and `read` is never run. The
    /// caller bounds the wait (`tokio::time::timeout`); the read goes on.
    pub fn read(
        &'static self,
        key: K,
        read: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> impl Future<Output = Result<T, String>> + Send + 'static {
        let mut answer = {
            let mut flying = self.flying.lock().unwrap();
            match flying.get(&key) {
                Some(under_way) => under_way.clone(),
                None => {
                    let (tell, answer) = watch::channel(None);
                    flying.insert(key.clone(), answer.clone());
                    crate::runtime::spawn_blocking(move || {
                        let landed = Landed {
                            reads: self,
                            key: Some(key),
                        };
                        let got = read();
                        // Off the list first: a caller after this starts a
                        // fresh read rather than taking this answer as new.
                        drop(landed);
                        let _ = tell.send(Some(got));
                    });
                    answer
                }
            }
        };
        async move {
            let got = answer
                .wait_for(Option::is_some)
                .await
                .map_err(|_| "The read ended without an answer".to_string())?;
            got.clone().expect("waited for an answer")
        }
    }

    /// How many reads are under way.
    #[cfg(any(test, feature = "test-kit"))]
    pub fn under_way(&self) -> usize {
        self.flying.lock().unwrap().len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Condvar, LazyLock};
    use std::time::Duration;

    /// A read that waits until `open` is opened, counting how many start.
    struct Gate {
        open: Mutex<bool>,
        opened: Condvar,
        started: AtomicUsize,
    }

    impl Gate {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                open: Mutex::new(false),
                opened: Condvar::new(),
                started: AtomicUsize::new(0),
            })
        }

        fn read(self: &Arc<Self>) -> impl FnOnce() -> Result<usize, String> + Send + 'static {
            let gate = self.clone();
            move || {
                let n = gate.started.fetch_add(1, Ordering::SeqCst) + 1;
                let mut open = gate.open.lock().unwrap();
                while !*open {
                    open = gate.opened.wait(open).unwrap();
                }
                Ok(n)
            }
        }

        fn open(&self) {
            *self.open.lock().unwrap() = true;
            self.opened.notify_all();
        }
    }

    #[tokio::test]
    async fn asking_again_for_a_read_that_never_answers_starts_no_other() {
        static READS: LazyLock<SlowReads<String, usize>> = LazyLock::new(SlowReads::default);
        let gate = Gate::new();
        for _ in 0..20 {
            let asked = READS.read("share/folder".into(), gate.read());
            let waited = tokio::time::timeout(Duration::from_millis(5), asked).await;
            assert!(waited.is_err(), "a stuck read answered");
        }
        // Give the one thread time to start.
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(gate.started.load(Ordering::SeqCst), 1);
        assert_eq!(READS.under_way(), 1);

        // The share answers: a caller waiting then gets that read's answer.
        let waiting = READS.read("share/folder".into(), gate.read());
        gate.open();
        assert_eq!(waiting.await, Ok(1));
        assert_eq!(READS.under_way(), 0);
        // After it, a new read is made.
        assert_eq!(READS.read("share/folder".into(), gate.read()).await, Ok(2));
    }

    #[tokio::test]
    async fn reads_of_different_keys_go_their_own_ways() {
        static READS: LazyLock<SlowReads<u8, usize>> = LazyLock::new(SlowReads::default);
        let gate = Gate::new();
        let a = READS.read(1, gate.read());
        let b = READS.read(2, gate.read());
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(READS.under_way(), 2);
        gate.open();
        let (a, b) = (a.await.unwrap(), b.await.unwrap());
        assert_eq!(a + b, 3);
    }

    #[tokio::test]
    async fn a_read_that_panics_lets_its_key_go() {
        static READS: LazyLock<SlowReads<u8, ()>> = LazyLock::new(SlowReads::default);
        let got = READS.read(1, || panic!("a broken read")).await;
        assert!(got.is_err());
        assert_eq!(READS.under_way(), 0);
        assert_eq!(READS.read(1, || Ok(())).await, Ok(()));
    }
}
