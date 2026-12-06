//! WebKitGTK's renderer on Linux. Its DMA-BUF renderer draws a blank window
//! on NVIDIA's own driver, so there the older one is used; everywhere else
//! the DMA-BUF one, as the older copies every frame through the CPU and
//! animations stutter on a large screen.

const VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
/// Present while NVIDIA's own kernel driver is loaded (not nouveau).
const NVIDIA_DRIVER: &str = "/proc/driver/nvidia/version";

/// Whether to turn the DMA-BUF renderer off: on NVIDIA's driver, unless the
/// user chose either way by setting the variable.
fn older_renderer(user_set: bool, nvidia: bool) -> bool {
    !user_set && nvidia
}

/// Whether WebKitGTK paints with the older renderer, every frame through
/// the CPU: the variable set to anything but "0", by `prepare` or the user.
fn older_in_use(value: Option<&std::ffi::OsStr>) -> bool {
    value.is_some_and(|v| v != "0")
}

/// Whether this process's windows paint through the CPU: the page then
/// skips its large movements (boot_script, motion.ts). False off Linux,
/// where the page judges for itself.
pub fn cpu_paint() -> bool {
    cfg!(target_os = "linux") && older_in_use(std::env::var_os(VAR).as_deref())
}

/// Called first thing in main, before any thread exists.
pub fn prepare() {
    if older_renderer(
        std::env::var_os(VAR).is_some(),
        std::path::Path::new(NVIDIA_DRIVER).exists(),
    ) {
        // SAFETY: the first statements of main, single-threaded.
        unsafe { std::env::set_var(VAR, "1") };
    }
}

#[cfg(test)]
mod tests {
    use super::{older_in_use, older_renderer};
    use std::ffi::OsStr;

    #[test]
    fn older_renderer_in_use_when_set_to_anything_but_zero() {
        assert!(older_in_use(Some(OsStr::new("1"))));
        assert!(older_in_use(Some(OsStr::new(""))));
        assert!(!older_in_use(Some(OsStr::new("0"))));
        assert!(!older_in_use(None));
    }

    #[test]
    fn older_renderer_only_on_nvidia_unless_the_user_chose() {
        assert!(older_renderer(false, true));
        assert!(!older_renderer(false, false));
        assert!(!older_renderer(true, true));
        assert!(!older_renderer(true, false));
    }
}
