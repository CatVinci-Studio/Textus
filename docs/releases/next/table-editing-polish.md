### Improved

- Dragging a table row or column by its grip now shows a dashed place where it will land, as dragging a block does, and dragging a row to the top or bottom of the window scrolls the document so it can go anywhere in a long table. A dragged column keeps its header shading.

### Fixed

- Pressing Enter twice at the end of a table to leave it no longer rewrites the table's separator row (`| --- |` became `| - |`) when the file is saved.
- Left arrow at the start of a table that opens the document now moves the caret to a new line above the table instead of jumping to the table's last cell, and Right arrow at the end of a table that ends the document now moves to a new line below it.
- Shift with an arrow key at the edge of a table no longer drops the cells you picked and selects text inside one cell.
- Cells copied from below a table's header row now paste into a spreadsheet one row per line, without a blank row between each.
- Hovering a display formula (or a diagram) now shows the drag handle for the formula, not for the paragraph below it.
