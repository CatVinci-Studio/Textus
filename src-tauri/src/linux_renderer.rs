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
    use super::older_renderer;

    #[test]
    fn older_renderer_only_on_nvidia_unless_the_user_chose() {
        assert!(older_renderer(false, true));
        assert!(!older_renderer(false, false));
        assert!(!older_renderer(true, true));
        assert!(!older_renderer(true, false));
    }
}
