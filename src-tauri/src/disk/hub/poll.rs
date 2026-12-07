//! Looking again, from the backend, at what the system doesn't report: a
//! network drive (another machine's changes), a phone, a folder the
//! system's watch limit left out - only what is in sight, in a window on
//! screen (a tab in the back is looked at as it comes forward). One loop
//! for the app, never a timer per window or per tab.
//!
//! How often is measured, not guessed: the poll may take at most one
//! part in [`SHARE`] of the time its looks take (a share answering each
//! look in 20 ms with 10 open documents is looked at every 10 s, a local
//! disk every second). A look that never comes back holds one thread for
//! its path, and that path is not looked at again until it does.

use super::{send, Hub, Kind};
use crate::disk::version::DiskState;
use crate::locks::locked;
use crate::slow_reads::SlowReads;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tauri::Manager;

/// The soonest a path is looked at again.
const FLOOR: Duration = Duration::from_secs(1);
/// The poll's share of the time its looks take: one part in this.
const SHARE: u32 = 50;

/// Looks under way, one per path.
static LOOKS: LazyLock<SlowReads<(PathBuf, Kind), DiskState>> = LazyLock::new(SlowReads::default);
/// Time spent looking since the last round, in nanoseconds.
static SPENT: AtomicU64 = AtomicU64::new(0);

/// How long to wait before the next round, from the time the last one's
/// looks took.
pub(super) fn next_round(spent: Duration) -> Duration {
    (spent * SHARE).max(FLOOR)
}

pub(super) fn start(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut wait = FLOOR;
        loop {
            tokio::time::sleep(wait).await;
            let Some(hub) = app.try_state::<Hub>() else {
                return;
            };
            let polled: Vec<(PathBuf, Kind)> = locked(&hub.0).watched_in_sight().collect();
            look_at(polled);
            wait = next_round(Duration::from_nanos(SPENT.swap(0, Ordering::Relaxed)));
        }
    });
}

/// Looks at each of `paths` again on a blocking thread, what differs sent
/// as it comes; a path whose last look hasn't come back is not looked at
/// again, its answer awaited instead.
pub(super) fn look_at(paths: Vec<(PathBuf, Kind)>) {
    for key in paths {
        let path = key.0.clone();
        let look = LOOKS.read(key.clone(), move || {
            let started = Instant::now();
            let now = DiskState::of(&path);
            SPENT.fetch_add(started.elapsed().as_nanos() as u64, Ordering::Relaxed);
            Ok(now)
        });
        tauri::async_runtime::spawn(async move {
            let (Ok(now), Some(hub)) = (look.await, super::hub()) else {
                return;
            };
            let changed = locked(&hub.0).differences(&[(key.0, key.1, now)]);
            send(changed);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_slow_drive_is_looked_at_less_often_a_fast_one_no_sooner_than_the_floor() {
        assert_eq!(next_round(Duration::from_micros(30)), FLOOR);
        assert_eq!(
            next_round(Duration::from_millis(200)),
            Duration::from_secs(10)
        );
    }
}
