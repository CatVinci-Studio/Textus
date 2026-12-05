### Fixed

- A pinch that starts over a database or another plugin block in a note now finishes cleanly. Before, the block could stay stretched and cut off until the next pinch, and then jump.
- A plugin block taller than Textus allows for a block keeps its own bar in view while its content scrolls under it. This needs the plugin to support it, as Database 0.11.0 does.
- A plugin's menu opens where you clicked in a zoomed note on older macOS and iOS, instead of shifted away from it.
- Tooltips in a plugin's page close when you scroll or zoom, instead of staying behind at their old spot.
