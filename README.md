# Timeline

An offline VS Code extension for inspecting time-based data on a canvas timeline. Timeline contributes a single view to the bottom panel, alongside Output and Terminal, inside a custom panel view container named **Timeline** (`vscodeTimeline`). The view itself is the webview view `vscodeTimeline.timelineView`.

- **Extension ID:** `local.vscode-timeline`
- **Requires:** VS Code 1.110.0 or newer (`^1.110.0`)
- **Version:** 0.7.0

## Features

- **Single Timeline view in the bottom panel** — a custom panel view container (`vscodeTimeline`, titled "Timeline") holds one webview view (`vscodeTimeline.timelineView`). It updates live and keeps its context while hidden.
- **Canvas trace rendering** — lanes are derived from the data in order of first appearance. Items are drawn as labeled blocks (colors from `color` or a deterministic per-lane palette) over a time axis with nice 1/2/5 ticks labeled in `ns`, `µs`, `ms`, or `s`, dashed vertical grid lines, and a bottom overview/minimap showing all items and the selected range. The detail timeline does not draw a selection overlay; selected ranges are shown in the overview.
- **Multiple data sources** — the built-in Sample Trace loaded on demand from the view title or right-click context menu, timestamped lines or JSON parsed from the active editor selection, the public extension API, and data contributed by other extensions through registered data providers (for example, a separate GPX extension without any GPX code in Timeline).
- **Public time-window service** — other extensions can read and subscribe to the selected time window (`apiVersion: 1`), set or clear it programmatically, and filter their own data. See [docs/extension-api.md](docs/extension-api.md).
- **Data-provider extension point** — other extensions register providers (`registerDataProvider`, `getDataProviders`, `onDidChangeDataProviders`) and ask Timeline to show one or more resources (`showResources`) with deterministic provider selection, cooperative cancellation, structured `shown`/`unhandled`/`cancelled`/`error` results, and UI labels derived from provider metadata.
- **Time range selection** — draw a time range directly on the main timeline or the overview; the selection box is shown in the overview, and drawing or adjusting it there zooms the main timeline continuously to follow it while dragging; slide the box horizontally by dragging inside it; drag its left/right handles to resize it; double-click the box (or use the **Zoom to selection** button / `Enter`) to zoom to it; mouse wheel zooms around the cursor (`Shift`+wheel pans); `+`, `-`, and `0` provide keyboard zoom/Fit; **Fit**, **Clear**, `Esc`, and clicking an empty area clear or reset as appropriate.
- **Cross-view selection feedback** — data points overlapping the drawn range are highlighted in the main timeline (other items are dimmed), listed in the **Points in range** side pane, highlighted in the overview (other items are dimmed), reflected in the status bar, exposed through API events and the `vscodeTimeline.hasSelection` context key, and highlighted on their source lines in visible editors when the items carry source line numbers (such as line-based editor selections).
- **Context menus and zoom commands** — right-click anywhere in the Timeline view for a native VS Code context menu with **Zoom to Item** (on point rows), **Zoom to Selection**, **Zoom In**, **Zoom Out**, **Clear Zoom**, **Clear Selection**, **Reveal Item in Editor** (on point rows with source lines), **Load Sample Trace**, and **Clear Data**. Selection-only entries appear when a range is selected, and point-row entries appear on the **Points** pane. The Timeline view title menu also exposes the zoom, selection, sample-trace, and clear-data commands.
- **Follow editor selection setting** — `vscodeTimeline.followEditorSelection` (default `true`) controls whether the active editor selection feeds the view. Toggling it applies immediately to the data, view, status bar, and editor highlights.

## Usage

### Opening the Timeline view

- Click **Timeline** in the bottom panel (next to Output, Terminal, etc.).
- Or run the command **Timeline: Focus Timeline View** (`vscodeTimeline.focus`) from the Command Palette or a keybinding.

### Using the sample trace

The Timeline view starts empty when the extension activates. Run **Timeline: Load Sample Trace** from the Command Palette, the Timeline view title menu, or the right-click context menu to load the built-in Sample Trace. It contains 16 items in the **Low Level**, **High Level**, and **System** lanes across a 550 ns – 1600 ns domain. Running the command again restores the sample and resets the zoom and selection.

When the sample trace or the empty timeline is showing and the current non-empty editor selection contains no parseable items, the view keeps the current data and shows the notice `No timestamped rows found in the current selection.`

### Clearing the data

Run **Timeline: Clear Data** from the Command Palette, the Timeline view title menu, or the right-click context menu to replace the current data with the empty timeline. It clears the selection range and zoom at the same time, updating the webview, status bar, points pane, and editor highlights. While `vscodeTimeline.followEditorSelection` is enabled, changing the active editor selection afterwards loads selection data again as usual.

### Feeding data from an editor selection

With `vscodeTimeline.followEditorSelection` enabled, select text in any text editor — including untitled buffers and plain-text documents — and the Timeline view updates automatically. Parsing runs JSON first and timestamped lines second.

- Parsed selection data is labelled `Selection: <file name>` in the view and uses the source subtitle **Editor selection**.
- Clearing the selection, switching to an editor without a selection, or selecting text with no parseable items falls back to the empty timeline if the view was showing selection data. API- and provider-provided data are left alone in that case; however, a parseable active editor selection can replace provider data while `vscodeTimeline.followEditorSelection` is enabled.
- Source line numbers are the actual lines in the document, offset from where the selection starts (selecting lines 5–7 yields source lines 5–7). Line-based items get source line numbers; JSON items do not.

#### Timestamped lines

Each line contains a point time or a start/end range, an optional unit, optional bullet/lane markers, and an optional label.

```text
// Trace excerpt
# Another comment style
- 600 ns Item 5
600 - 720 ns Item 5
[High Level] 840ns - 915ns Item 7
- 1.1us to 1.15us [Low] Item 11
700µs: [Bus] Setup
0.5 ms - 1 ms Window
10ns – 20ns En dash
10ns — 20ns Em dash
10ns .. 20ns Dot dot
10ns to 20ns Lower to
600..720ns Inherited unit
300 - 400 ms Inherited from second
```

Rules:

- Blank lines and lines whose trimmed text starts with `//` or `#` are ignored. Comments are line-start only (trailing `//` is part of the label).
- An optional bullet (`-`, `*`, `•`, or `>`) followed by whitespace is stripped when a time follows it. `- 600ns` is a bulleted point; `-600ns` is a negative time.
- An optional leading `[Lane]` before the time sets the lane. A `[Lane]` at the start of the label (for example `600ns - 720ns [High Level] Item 5`) also sets the lane and removes the bracket from the label.
- Times are numbers in seconds when parsed: optional sign, decimals, trailing or leading dot, and scientific notation (`1e-3 s`) are accepted. Units are `ns`, `us`, `µs`, `μs`, `ms`, and `s`, case-insensitive, with or without whitespace between number and unit (`600 ns` or `600ns`). `us`, `µs`, and `μs` all normalize to microseconds.
- At least one time token on a line must include a unit; the other inherits it. If the start has no unit, it inherits from the end (`300 - 400 ms` is 300 ms to 400 ms); if the end has no unit, it inherits from the start (`600..720ns` is 600 ns to 720 ns). A line with no unit anywhere is ignored.
- Range separators are `-`, `–` (en dash), `—` (em dash), `..`, or the word `to` (case-insensitive, with whitespace around it). Separators can be compact (`600ns-720ns`) or spaced. A single time with no separator creates a point (`start === end`). Reversed ranges are swapped so start is always less than or equal to end; equal times stay as zero-width points.
- The label is the remaining text after the time(s); an optional leading `:`, `|`, or whitespace is stripped. If no label remains, it becomes `Event N`, where `N` is the 1-based position among the matched items in the selection.
- The default lane is `Events`.
- Only lines beginning with a time (after optional bullet and `[Lane]`) are recognized; text such as `Item 600ns` is ignored.

#### JSON items

The whole selection must be valid JSON: either a top-level array `[...]` or an object `{ "items": [...] }`.

```json
{
  "items": [
    { "label": "Task A", "lane": "High", "color": "#4f5fd6", "start": "10ns", "end": "20ns" },
    { "label": "Task B", "lane": "Low", "start": "1 us", "end": "2.5" },
    { "label": "Point", "start": "100 ms" }
  ]
}
```

- `start` is required and must be a non-empty string containing a time with a unit (`ns`, `us`, `µs`, `μs`, `ms`, `s`; same aliases and number forms as line syntax).
- `end` is optional; if omitted the item is a point. When `end` omits its unit, it inherits the unit of `start` (for example `"start": "1 us", "end": "2.5"` is 1 µs to 2.5 µs). Reversed ranges are swapped.
- `label` is optional (fallback `Item N`, numbered by accepted items); `lane` is optional (fallback `Events`); `color` is an optional CSS color string used for the item's fill; `category` is ignored by the selection adapter.
- Non-object entries, entries without a valid string `start`, entries with a non-string or invalid `end`, and empty entries are skipped. Other fields are ignored.
- If the selection is not valid JSON or yields no items, the line parser is tried next. JSON items have no source line numbers, so they cannot highlight or reveal source lines.

### Mouse and keyboard controls

| Action | Where | Behavior |
| --- | --- | --- |
| Drag on empty area | Main timeline | Draws a new time range with a live preview shown in the overview; releasing commits the selection. Maps to the current zoomed viewport. |
| Drag on empty area | Overview | Draws a new time range with a live preview in the overview; the main timeline zooms continuously to follow the box while dragging, and releasing commits the selection. Maps to the full data domain. |
| Drag inside the box | Main timeline | Slides the selection horizontally while keeping its width, clamped to the data domain. |
| Drag inside the box | Overview | Slides the selection horizontally while keeping its width, clamped to the data domain; the main timeline zooms continuously to follow the moved box. |
| Drag left/right handle | Main timeline | Resizes the selection's start or end edge (minimum span enforced, clamped to the data domain). |
| Drag left/right handle | Overview | Resizes the selection's start or end edge while the main timeline zooms continuously to follow the resized box. |
| Double-click inside the box or on a handle | Main timeline or overview | Zooms the viewport to the selected range. |
| Click empty area | Main timeline or overview | Clears the selection. |
| Mouse wheel | Main timeline | Zooms in/out around the cursor. (The overview does not handle wheel events.) |
| `Shift` + mouse wheel | Main timeline | Pans the viewport horizontally. |
| Toolbar **Zoom to selection** | Toolbar | Zooms to the selected range; disabled when no range is selected. |
| Toolbar **−** / **+** | Toolbar | Zooms out / in around the viewport center. |
| Toolbar **Fit** | Toolbar | Resets the zoom to fit the full data range (same as **Clear Zoom**). |
| Toolbar **Clear** | Toolbar | Clears the selection; disabled when no range is selected. |
| Right-click | Timeline view | Opens the native context menu with **Zoom to Selection**, **Zoom In**, **Zoom Out**, **Clear Zoom**, **Clear Selection**, **Load Sample Trace**, and **Clear Data**; selection entries are hidden when no range is selected. |
| Right-click a point row | Points pane | Adds **Zoom to Item** and, when the item has a valid source line and URI, **Reveal Item in Editor** to the context menu. |
| `Escape` | Timeline view focused | Clears the selection. |
| `Enter` | Timeline view focused | Zooms to the selection (ignored when focus is on a button or link). |
| `+` or `=` | Timeline view focused | Zooms in around the viewport center. |
| `-` or `_` | Timeline view focused | Zooms out around the viewport center. |
| `0` | Timeline view focused | Fits the full data range (clears the zoom). |

Keyboard shortcuts are ignored while typing in input fields and when `Ctrl`, `Meta`, or `Alt` is held. The cursor changes to a grab hand inside the box, horizontal resize arrows over handles, and a crosshair elsewhere. The overview always shows the entire data domain and draws the selection box; the detail timeline does not draw a selection overlay. Drawing or adjusting a box on the overview keeps the main timeline zoomed to that box continuously during the drag; cancelling the drag restores the previous range and viewport.

The Timeline view title bar also has a **...** menu with **Zoom to Selection**, **Clear Zoom**, **Zoom In**, **Zoom Out**, **Clear Selection**, **Load Sample Trace**, and **Clear Data**. All context-menu entries call the same registered commands, so they stay in sync with the toolbar, keyboard shortcuts, status bar, and extension API.

### Status bar, points pane, and editor highlights

When a range is active, every item that overlaps it (inclusive of endpoints) is treated as selected:

- **Timeline and overview:** selected items stay fully opaque and get an accent outline; non-selected items are dimmed (0.28 opacity on the timeline, 0.35 in the overview). The overview also fills the selected range.
- **Points side pane:** the header reads `Points in range (M / N)` and lists the selected items sorted by start time, each with its color swatch, label, `lane · start – end`, and an `L<line>` badge when a valid 1-based integer source line exists. Without a range, the header reads `All points (N)` and all items are listed. Clicking a row opens the source document and scrolls its source line into view without changing the editor selection, when the item has a source line and a source URI (on the item or the dataset).
- **Status bar:** an item on the right shows `Timeline: N points` when no range is active, or `Timeline: M of N points · <start> – <end>` when a range is active (with singular `point` when N is 1; times are formatted automatically in ns/µs/ms/s). Its tooltip shows the data title, source, total points, selection count/range, and `Click to focus the Timeline view.` Clicking the item runs `vscodeTimeline.focus`. The status bar updates immediately when data or selection changes.
- **Source editor lines:** selected items with valid 1-based integer source line numbers highlight their whole line in visible editors for that document, using the theme's find-match background and overview ruler color. Highlights update when the range or data changes and disappear when the selection is cleared. This applies to line-based selections (and to API data that supplies an integer `sourceLine` plus a source URI on the item or dataset).
- **Extension-facing signals:** `onDidChangeSelection` fires with the range, selected items, change source, `dataId`, and `windowChanged`; the context key `vscodeTimeline.hasSelection` is set to `true`/`false` for use in `when` clauses.

### `vscodeTimeline.followEditorSelection`

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `vscodeTimeline.followEditorSelection` | boolean | `true` | Parse timestamped lines (or JSON items) from the active editor selection and show them in the Timeline view. |

- While enabled, changing the active editor, changing its selection, or editing a document with an active selection re-parses the selected text; parseable selections replace the current data and reset the range and zoom. Changes to the selected text that keep the same line range are still detected.
- Setting it to `false` stops following immediately. If the view is currently showing selection data, it falls back to the empty timeline right away; the view, status bar, points pane, and editor highlights all update at once.
- Setting it back to `true` immediately parses the current active selection (if any) and shows it; otherwise the current data remains.
- Only an explicit `false` disables following.

## Commands

| Command | ID | Description |
| --- | --- | --- |
| Timeline: Focus Timeline View | `vscodeTimeline.focus` | Opens and focuses the Timeline view in the bottom panel. |
| Timeline: Load Sample Trace | `vscodeTimeline.loadSampleTrace` | Replaces the current data with the built-in Sample Trace and clears the selection and zoom. |
| Timeline: Clear Data | `vscodeTimeline.clearData` | Replaces the current data with the empty timeline and clears the selection and zoom. |
| Timeline: Zoom to Selection | `vscodeTimeline.zoomToSelection` | Zooms the viewport to the current time range; does nothing if no range is selected. |
| Timeline: Zoom In | `vscodeTimeline.zoomIn` | Zooms the viewport in around the viewport center. |
| Timeline: Zoom Out | `vscodeTimeline.zoomOut` | Zooms the viewport out around the viewport center. |
| Timeline: Clear Zoom | `vscodeTimeline.clearZoom` | Resets the zoom to fit the full data range while keeping the current selection. |
| Timeline: Clear Selection | `vscodeTimeline.clearSelection` | Clears the current time range selection. |
| Timeline: Zoom to Item | `vscodeTimeline.zoomToItem` | Zooms the viewport to a specific data item; available from the context menu on a point row (not shown in the Command Palette because it needs an item). Point items zoom to a small window centered on the point. |
| Timeline: Reveal Item in Editor | `vscodeTimeline.revealItem` | Opens the item's source document and reveals its source line; available from the context menu on a point row with a valid source line (not shown in the Command Palette because it needs an item). |

`zoomToItem` and `revealItem` accept an item id string or a context object with an `itemId` property (the shape VS Code passes from a `webview/context` menu). The Timeline view title menu and the webview context menu filter selection commands using the `vscodeTimeline.hasSelection` context key and the webview's `data-vscode-context` state (`webviewSection`, `timelineHasSelection`, `timelineZoomed`, `timelineItemHasSource`).

## Configuration

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `vscodeTimeline.followEditorSelection` | boolean | `true` | Parse timestamped lines from the active editor selection and show them in the Timeline view. |

Toggling the setting re-synchronizes immediately: disabling it swaps selection-based data for the empty timeline (when applicable), and re-enabling it parses the active selection. The webview, status bar item, points pane, and source editor line highlights all update from the same data/selection state.

## Extension API

Activating the extension returns a `TimelineApi` (`apiVersion: 1`) that is both the time-window service and the data-provider extension point. Get it from another extension with:

```ts
import * as vscode from 'vscode';
import type { TimelineApi } from './timelineApiTypes'; // copy declarations from docs/extension-api.md

const api = await vscode.extensions.getExtension<TimelineApi>('local.vscode-timeline')?.activate();
```

- A consuming extension may declare `"extensionDependencies": ["local.vscode-timeline"]` in its own manifest so Timeline activates first (optional; recommended for providers).
- Consumers that may load before Timeline 0.7.0 should guard at runtime: `if (!api || api.apiVersion !== 1) { return; }`.
- All public types and the full copy-paste declarations live in **[docs/extension-api.md](docs/extension-api.md)** (including `ContributedTimelineItem` with optional `id`/`label`/`lane`, `TimelineSourceKind`, `RangeChangeSource`, `TimelineSelectionEvent`, provider types, and `ShowResourcesResult`). `src/extension.ts` re-exports every public type.

### Methods

| Method | Description |
| --- | --- |
| `apiVersion` | Literal `1`. |
| `setData(data)` | Replaces the timeline data, resets selection and viewport, and fits the view. Normalizes input: drops malformed items, defaults labels to `Item N` and lanes to `Events`, swaps reversed item ranges, makes duplicate IDs unique, forces **`sourceKind: 'api'`**, defaults blank `title` to `Timeline API` and blank `id` to `timeline-data`, and drops provider metadata. Omitted `domain` is derived from item extents. Malformed or throwing input is a no-op (no supersede, state change, or event). Supersedes not-yet-applied `showResources` calls. |
| `getData()` | Returns the current normalized `TimelineData` (sample, selection, API, empty, or provider data). Shared reference — read-only. |
| `getSelection()` | Returns a fresh copy of the current selected `TimeRange` in seconds, or `null`. |
| `getSelectedItems()` | Returns a fresh array of items overlapping the current range (inclusive of endpoints) in `itemsInRange` order; empty when no range is selected. |
| `setSelection(range)` | `null` clears the selection. Valid `{ start, end }` (finite, `start < end`) is clamped to the data domain and applied (source `api`), updating all UI surfaces and emitting a selection event. Returns `true` when accepted (applied/already equal/exact `null`) and `false` when ignored (malformed, throwing read, reversed, equal ends, no positive overlap, or API disposed). Validation happens before clamping, so reversed or out-of-domain input never clears an active selection. Repeated/equal ranges (within `rangesEqual` tolerance `1e-12` of the span) are no-ops. |
| `clearSelection()` | Clears the current range selection (no event when already `null`). |
| `onDidChangeData(listener)` | Fires with the new `TimelineData` whenever data changes. Returns a `vscode.Disposable`. |
| `onDidChangeSelection(listener)` | Fires with `{ range, items, source, dataId, windowChanged }` when the range or data changes. `windowChanged` is `true` only when the range actually changed (including clear and the reset from loading new data); `dataId` is the dataset id; `source` can be `draw`, `slide`, `resize`, `clear`, `keyboard`, `host`, `api`, `editor`, or `provider`. Returns a `vscode.Disposable`. |
| `registerDataProvider(provider)` | Registers a provider (`{ id, displayName, canHandle, provideData }`), trimming `id`/`displayName` and keeping registration order. Invalid/duplicate input throws deterministic `Error` messages without changing state. Returns an idempotent `vscode.Disposable`; unregistering keeps displayed data and does not cancel in-flight calls. |
| `getDataProviders()` | Returns fresh `{ id, displayName }` snapshots in registration order; `[]` after disposal. |
| `onDidChangeDataProviders(listener)` | Fires synchronously with fresh provider-info snapshots after successful register/unregister. |
| `showResources(resources, options?)` | Asks a registered provider to turn one or more resources into timeline data. Validates input first; returns `{ status: 'shown', data }`, `{ status: 'unhandled' }`, `{ status: 'cancelled' }`, or `{ status: 'error', message }` and never rejects. Options: `providerId` (exact, case-sensitive; skips `canHandle`) and `reveal` (default `true`, awaited). |
| `reveal()` | Opens and focuses the Timeline view (`workbench.view.extension.vscodeTimeline`); resolves when done. |

### Semantics to rely on

- **Units and overlap:** all API times are numeric seconds; overlap is inclusive of endpoints. Item ranges that are reversed are swapped during normalization, but reversed window input to `setSelection` is rejected.
- **Subscribe before read:** subscribe to `onDidChangeSelection` first, then read `getSelection()` once; reading before subscribing can miss a change. Filter only when `windowChanged === true`; reset when `range === null`.
- **Read-only results:** every returned object (`getData()`, event data/items, `ShowResourcesResult.data`) is a shared internal reference except the fresh copies above. Treat returned data as read-only. Provider `items` are normalized; only `start`/`end` are required, `id`/`label`/`lane` default deterministically, and `domain` is preserved or omitted and derived. Provider metadata appears only on provider (`sourceKind: 'provider'`) data.
- **Listeners:** fan-out uses a snapshot (add/remove during emission is deterministic) and isolates exceptions (a throwing listener is logged as `Timeline API listener failed: <detail>` and does not abort the triggering call).
- **Provider selection:** `showResources` takes a registration-order snapshot at call start. A string `providerId` must match an exact registered id (unknown id returns `error`); non-string `providerId` and invalid `options` are treated as omitted. Otherwise the first provider whose `canHandle` returns truthy is chosen; failures are logged and skipped.
- **Last-writer-wins concurrency:** Timeline is a single shared surface. A newer valid `showResources` or `api.setData`, and any host/editor data load, cancels not-yet-applied in-flight `showResources` calls; `setSelection`/`clearSelection` do not. Each `canHandle`/`provideData` receives its own fresh resource-array copy.
- **Cancellation:** cooperative via `context.cancellationToken`. A provider that ignores it (or hangs in `canHandle`) keeps only its own call pending; newer calls proceed. A superseded/canceled call returns `cancelled` and late results/errors are ignored.
- **Reveal:** awaited after applying data. Once data is applied the call is non-cancellable: superseding or disposal during reveal still returns `shown`; reveal failure is logged but still `shown`.
- **Activation caveat:** `showResources` only sees providers in active extensions. A contributing extension should activate and register first (its contributed command does this); generic callers cannot auto-discover inactive providers.
- **Provider labels:** provider data uses the source subtitle `Extension: <displayName>` (or `Extension data` when the provider metadata is missing/blank) across the webview and status bar.
- **Format-agnostic core:** Timeline performs no file I/O or format parsing for providers. Provider errors return exact messages (`Provider "<id>" returned invalid timeline data.`, `Provider "<id>" returned no valid timeline items.`, `Timeline data provider "<id>" failed: <detail>`, `Unknown Timeline data provider "<id>"`, `Invalid resources passed to showResources.`).
- **Post-disposal:** `registerDataProvider` throws `Timeline API has been disposed.`; getters remain readable; `setData`/`clearSelection` are no-ops; `setSelection` returns `false`; `reveal()` resolves as a no-op; `showResources` still validates input first (empty → `unhandled`, malformed → `error`, valid non-empty → `cancelled`).
- **`followEditorSelection` coexistence:** provider data is left untouched when the active editor selection is empty/unparseable, but a parseable selection can replace provider data while `vscodeTimeline.followEditorSelection` is enabled (an editor load also supersedes in-flight `showResources` calls). Disable the setting or clear the editor selection to isolate provider data.

### Example: filter your own data by the selected window

```ts
import * as vscode from 'vscode';
import type { TimeRange, TimelineApi } from './timelineApiTypes';

const extension = vscode.extensions.getExtension<TimelineApi>('local.vscode-timeline');
const timeline = await extension?.activate();
if (!timeline || timeline.apiVersion !== 1) {
    return;
}
const renderWindow = (range: TimeRange | null): void => {
    if (range === null) {
        renderAllRecords();
        return;
    }
    renderFilteredRecords(
        records.filter((record) => record.end >= range.start && record.start <= range.end)
    );
};
// Subscribe first, then read the current window once so no change is missed.
const unsubscribe = timeline.onDidChangeSelection(({ range, windowChanged }) => {
    if (windowChanged) {
        renderWindow(range);
    }
});
renderWindow(timeline.getSelection());
```

### Quick-start: an external GPX provider extension

Timeline does **not** parse GPX and contains no GPX code; the following is an external extension pattern (full skeleton and imports in [docs/extension-api.md](docs/extension-api.md)). The provider extension owns its command/menu and declares `"extensionDependencies": ["local.vscode-timeline"]`; `TimelineDataProvider`, `ContributedTimelineItem`, `TimelineApi`, and the `timeline` handle come from the declarations linked above.

```jsonc
{
    "contributes": {
        "commands": [{ "command": "exampleGpx.showInTimeline", "title": "Show GPX in Timeline" }],
        "menus": {
            "explorer/context": [
                { "command": "exampleGpx.showInTimeline", "when": "resourceExtname == .gpx", "group": "navigation" }
            ]
        }
    },
    "extensionDependencies": ["local.vscode-timeline"]
}
```

```ts
const provider: TimelineDataProvider = {
    id: 'example.gpx',
    displayName: 'GPX tracks',
    canHandle: (resources) =>
        resources.length > 0 && resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx')),
    async provideData(resources, context) {
        const items: ContributedTimelineItem[] = [];
        for (const uri of resources) {
            if (context.cancellationToken.isCancellationRequested) {
                break;
            }
            context.log(`Reading ${uri.toString()}`);
            const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
            // Parse GPX yourself; GPX timestamps become numeric seconds via Date.parse(t) / 1000.
            items.push(...parseGpxToTimelineItems(text, uri.toString()));
        }
        return { title: 'GPX Tracks', items };
    }
};

// On activation, push the disposable into context.subscriptions so it unregisters on deactivate.
context.subscriptions.push(timeline.registerDataProvider(provider));

// In the GPX extension's own command:
const result = await timeline.showResources(selectedUris);
if (result.status === 'error') {
    void vscode.window.showErrorMessage(result.message);
} else if (result.status === 'unhandled') {
    void vscode.window.showWarningMessage('No Timeline provider handled the selected resources.');
}
```

Times in API data are numeric seconds; the selection formats (lines and JSON) accept human-readable units such as `ns`, `µs`, `ms`, and `s` and convert them to seconds internally.

## Offline & security

- **Fully offline:** the extension makes no runtime network requests and has no telemetry or remote dependencies. Core features work without an internet connection.
- **No CDN:** all assets are bundled locally. The webview loads `resources/timeline.html`, `resources/timeline.css`, and the compiled `out/webview/webview/main.js` via `webview.asWebviewUri`; the panel icon is `resources/timeline-icon.svg`. The webview's `localResourceRoots` is restricted to `out/webview` and `resources`.
- **Restricted CSP:** the webview enforces `default-src 'none'; style-src {{cspSource}} 'unsafe-inline'; script-src 'nonce-{{nonce}}' {{cspSource}}; img-src {{cspSource}} data:;` with a fresh random nonce on every load. Scripts are limited to the nonce/local webview source, no remote origins are allowed, and inline styles are permitted only for local styling such as point color swatches.
- **Zero production dependencies:** `package.json` declares no runtime `dependencies`; only `devDependencies` for building and testing. Per `AGENTS.md`, production dependencies must not be added without explicit user confirmation.

## Development & testing

Requires Node.js 20.19 or newer (Node.js 22 LTS recommended) for building and testing, and VS Code 1.110.0 or newer for running the extension. The extension itself has no runtime dependencies.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm install` | Install development dependencies. |
| `npm run compile` | Compile the extension host (`tsc -p ./`) and the webview (`tsc -p ./tsconfig.webview.json`). |
| `npm run watch` | Watch both TypeScript projects in parallel. |
| `npm run lint` | Run ESLint over `src/`. |
| `npm run test` | Run the Mocha unit tests in `out/test/unit/**/*.test.js` (compile first). |
| `npm run test:coverage` | Run the unit tests under c8 with text and lcov coverage reports. |
| `npm run test:vscode` | Run the VS Code integration tests in `out/test/integration/**/*.test.js` via `@vscode/test-cli` (compile first). |
| `npm run clean:test` | Delete `out/`, recompile, and run the unit tests. |
| `npm run vscode:prepublish` | Packaging hook; currently runs `npm run compile`. |
| `npm run package` | Package the extension as a `.vsix` with `@vscode/vsce` (requires approval per `AGENTS.md`). |

### Launching the extension

Use the **Run Timeline Viewer** launch configuration in `.vscode/launch.json` (F5). It launches an Extension Development Host with `--extensionDevelopmentPath=${workspaceFolder}` and runs the pre-launch task `watch-timeline-viewer` (`npm run watch`).

### VS Code integration test executable

`.vscode-test.mjs` runs the integration tests from `out/test/integration/**/*.test.js` with `--disable-extensions`, `--disable-gpu`, `--no-sandbox`, `--skip-welcome`, `--skip-release-notes`, and `--disable-workspace-trust`.

It selects the VS Code-compatible executable to launch from `VSCODE_TEST_EXECUTABLE`, defaulting to `/usr/share/codium/codium`. If that file exists, it is passed to `@vscode/test-cli` as `useInstallation.fromPath`; otherwise `@vscode/test-cli` uses its default behavior.

Integration tests drive the webview through internal `vscodeTimeline._test.*` commands registered in `src/extension.ts` (for example state snapshots, status bar text, marked lines, and pointer dispatch). These are test hooks, not user-facing commands.

### Project structure

```text
src/
  extension.ts       Activation, command registration, API export, public type re-exports
  adapters/          Selection parsers: timestamp lines, JSON items, adapter interface
  services/          Trace parser, sample trace, empty timeline, public API types/adapter/core
                     (apiTypes.ts, api.ts, timelineApiCore.ts), data-provider registry
                     (dataProviderRegistry.ts), data normalization/status text, marker lines
  timeline/          Controller, webview view provider, status bar, editor markers, selection sync
  shared/            Data types, protocol, source labels (sourceLabel.ts), time/range math, drag interaction logic
  webview/           Canvas rendering, interactions, geometry, points list, theming
  test/              Unit tests (unit/) and VS Code integration tests (integration/)
resources/           timeline.html, timeline.css, timeline-icon.svg
out/                 Compiled JavaScript (generated by npm run compile)
```

Per `AGENTS.md`, code changes must be verified with `npm run test`, `npm run test:coverage`, `npm run test:vscode`, `npm run lint`, and `npm run compile`; files must stay under 600 lines; and production dependencies must not be added without explicit user confirmation.

---

Version 0.7.0
