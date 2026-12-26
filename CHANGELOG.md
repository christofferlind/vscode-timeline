# Changelog

## 0.2.0

### Added

- Right-click context menu in the Timeline view with Zoom to Selection, Zoom In, Zoom Out, Clear Zoom, Clear Selection, and Load Sample Trace.
- Point rows in the Points pane offer Zoom to Item and Reveal Item in Editor when the item has a source line.
- New commands to zoom in, zoom out, clear the zoom while keeping the selection, zoom directly to a data item, and reveal an item's source line.
- A menu on the Timeline view title with the zoom, selection, and sample-trace commands.

## 0.1.0

### Added

- A Timeline view in the bottom panel, alongside Output and Terminal, that displays time-based data on labeled lanes with a time axis and an overview minimap.
- A built-in sample trace, plus automatic timeline data from timestamped lines or JSON selected in the editor and a public API for other extensions.
- Draw a time range directly on the timeline or the overview, slide the box to move it, resize it from its handles, and zoom to the selected range by double-clicking the box, pressing Enter, or using the Zoom to selection button.
- Zoom with the mouse wheel, pan with Shift plus the mouse wheel, and use Fit, zoom in/out buttons, and keyboard shortcuts to navigate the timeline.
- Points inside the selected range are highlighted in the timeline and overview, listed in the Points in range pane, highlighted on their source lines in the editor, reflected in the status bar, and announced through the extension API.
- A setting to follow or ignore the active editor selection, and commands to focus the Timeline view, load the sample trace, zoom to the selection, and clear the selection.
- Fully offline operation with no runtime dependencies or remote assets.
