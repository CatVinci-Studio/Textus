### Improved

- On Linux, animations such as opening and closing the sidebar run smoothly on a large screen: Textus uses WebKitGTK's faster renderer, keeping the older one only with NVIDIA's own driver, where the faster one can leave the window blank. Setting `WEBKIT_DISABLE_DMABUF_RENDERER` yourself still chooses either way.
