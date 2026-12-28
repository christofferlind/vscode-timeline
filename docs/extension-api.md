# Timeline Extension API

Complete reference and quick-start for the public API of the **Timeline** extension (`local.vscode-timeline`, version 0.7.0, `apiVersion: 1`). It lets other extensions:

- read and subscribe to the selected time window (selection service), and
- contribute a data provider that converts resources (for example GPX files) into timeline data.

Timeline's core is format-agnostic: it contains no GPX code and performs no file I/O or parsing for contributed data. A separate GPX extension implements the provider contract below.

## Accessing the API

`activate()` returns the same `TimelineApi` object that is the service handle:

```ts
import * as vscode from 'vscode';
import type { TimelineApi } from './timelineApiTypes';

const extension = vscode.extensions.getExtension<TimelineApi>('local.vscode-timeline');
const api = await extension?.activate();
```

`./timelineApiTypes` is any local module where you copied the declarations below (Timeline is a VS Code extension, not an npm package you can import from). Alternatively, redeclare only the types you use.

- No global singleton, activation event, or extra command is needed; `Extension.activate()` triggers activation on demand.
- A consuming extension may declare `"extensionDependencies": ["local.vscode-timeline"]` in its own `package.json` so Timeline activates first (optional but recommended for providers).
- Consumers that may load before Timeline 0.7.0 should guard at runtime: `if (!api || api.apiVersion !== 1) { return; }`.
- The returned API object is the service; there is no separate `getApi()` export for external consumers.

## Copy-paste type declarations

These declarations match `src/services/apiTypes.ts`, `src/shared/timelineTypes.ts`, and `src/shared/protocol.ts`. Copy them into your extension to avoid a compile-time dependency on Timeline (you still need `@types/vscode` for `Disposable`, `Uri`, `CancellationToken`).

```ts
import type * as vscode from 'vscode';

export interface TimeRange {
    start: number; // seconds
    end: number; // seconds
}

export interface TimelineItem {
    id: string;
    label: string;
    lane: string;
    start: number; // seconds
    end: number; // seconds
    color?: string;
    category?: string;
    sourceLine?: number; // 1-based integer document line
    sourceUri?: string;
}

export interface TimelineDataProviderInfo {
    id: string;
    displayName: string;
}

export type TimelineSourceKind = 'sample' | 'selection' | 'api' | 'empty' | 'provider';

export interface TimelineData {
    id: string;
    title: string;
    items: TimelineItem[];
    domain?: TimeRange;
    sourceKind: TimelineSourceKind;
    sourceUri?: string;
    provider?: TimelineDataProviderInfo;
}

export type RangeChangeSource =
    | 'draw'
    | 'slide'
    | 'resize'
    | 'clear'
    | 'keyboard'
    | 'host'
    | 'api'
    | 'editor'
    | 'provider';

export interface TimelineSelectionEvent {
    range: TimeRange | null;
    items: TimelineItem[];
    source: RangeChangeSource;
    dataId: string;
    windowChanged: boolean;
}

export interface TimelineDataProviderContext {
    cancellationToken: vscode.CancellationToken;
    log(message: string): void;
}

export interface ContributedTimelineItem {
    id?: string;
    label?: string;
    lane?: string;
    start: number;
    end: number;
    color?: string;
    category?: string;
    sourceLine?: number;
    sourceUri?: string;
}

export interface ContributedTimelineData {
    id?: string;
    title?: string;
    items: ContributedTimelineItem[];
    domain?: TimeRange;
    sourceUri?: string;
}

export interface TimelineDataProvider extends TimelineDataProviderInfo {
    canHandle(resources: readonly vscode.Uri[]): boolean | Promise<boolean>;
    provideData(
        resources: readonly vscode.Uri[],
        context: TimelineDataProviderContext
    ): ContributedTimelineData | Promise<ContributedTimelineData>;
}

export interface ShowResourcesOptions {
    providerId?: string;
    reveal?: boolean; // default true
}

export type ShowResourcesResult =
    | { status: 'shown'; data: TimelineData }
    | { status: 'unhandled' }
    | { status: 'cancelled' }
    | { status: 'error'; message: string };

export interface TimelineApi {
    readonly apiVersion: 1;
    setData(data: TimelineData): void;
    getData(): TimelineData;
    getSelection(): TimeRange | null;
    getSelectedItems(): TimelineItem[];
    setSelection(range: TimeRange | null): boolean;
    clearSelection(): void;
    onDidChangeData(listener: (data: TimelineData) => void): vscode.Disposable;
    onDidChangeSelection(listener: (selection: TimelineSelectionEvent) => void): vscode.Disposable;
    registerDataProvider(provider: TimelineDataProvider): vscode.Disposable;
    getDataProviders(): readonly TimelineDataProviderInfo[];
    onDidChangeDataProviders(
        listener: (providers: readonly TimelineDataProviderInfo[]) => void
    ): vscode.Disposable;
    showResources(
        resources: readonly vscode.Uri[],
        options?: ShowResourcesOptions
    ): Promise<ShowResourcesResult>;
    reveal(): Thenable<void>;
}
```

## Time-window (selection) service

The "time window" is the currently selected range in the Timeline view. All times are numeric **seconds**. `null` means no window is selected. Overlap is **inclusive of endpoints** (an item spanning `[a, b]` overlaps window `[start, end]` when `end >= a && start <= b`).

### Methods

| Method | Behavior |
| --- | --- |
| `getSelection()` | Returns a fresh copy of the current window, or `null`. Mutating the returned object does not affect Timeline state. |
| `getSelectedItems()` | Returns a fresh array of items overlapping the current window, in `itemsInRange` order (start, end, id). Item objects are shared references (read-only). Empty array when no window is selected. |
| `setSelection(range)` | `null` clears the selection (equivalent to `clearSelection()`, source `clear`). Valid `{ start, end }` with finite numbers and `start < end` is clamped to the data domain and applied (source `api`); every UI surface updates and a selection event fires. See validation rules below. |
| `clearSelection()` | Clears the current window. No event when already `null`. |
| `onDidChangeData(listener)` | Fires with the new `TimelineData` whenever data changes (any source). Returns a `vscode.Disposable`. |
| `onDidChangeSelection(listener)` | Fires whenever the range **or** the data changes. See event fields below. Returns a `vscode.Disposable`. |
| `getData()` | Returns the current normalized `TimelineData` (sample, selection, API, empty, or provider data). Shared reference — read-only. |
| `setData(data)` | Replaces the timeline data, resets selection and viewport, fits the view, and supersedes not-yet-applied `showResources` calls. Normalizes input: drops malformed items, defaults labels to `Item N` and lanes to `Events`, swaps reversed item ranges, makes duplicate IDs unique, forces `sourceKind: 'api'`, defaults blank `title` to `Timeline API` and blank `id` to `timeline-data`, and **drops provider metadata**. Omitted `domain` is derived from item extents. Malformed or throwing input is a no-op (no supersede, state change, or event). |
| `reveal()` | Opens and focuses the Timeline view; resolves when done. |

### `setSelection` rules

- Only exact `null` clears. `undefined`, non-objects, throwing property reads, `NaN`/`Infinity`, equal endpoints (`start === end`), and reversed ranges (`start > end`) are **ignored** with no state change or event.
- Validation happens **before** clamping: reversed window input is rejected (unlike reversed *item* ranges, which are swapped during normalization).
- The valid range is clamped to the current data domain; if there is no positive overlap it is ignored and the existing selection is preserved (never cleared). Empty data has derived domain `{ start: 0, end: 1 }`, so a range overlapping it is accepted with zero selected items.
- Setting a range equal to the current one (including after clamping) is a no-op with no event. Equality uses a small relative tolerance (`1e-12` of the span), so near-identical ranges are no-ops.
- Return value: `true` when the input was accepted (a valid range applied or already equal, or exact `null` idempotent clear); `false` when ignored (malformed, throwing read, no positive overlap, or API disposed). After disposal it is a no-op returning `false`.
- `setSelection`/`clearSelection` do **not** supersede in-flight `showResources` calls.

### Selection event fields

`onDidChangeSelection` fires on both data and range changes with:

| Field | Meaning |
| --- | --- |
| `range` | Current selected window, or `null`. |
| `items` | Selected items for that range (shared references). |
| `source` | What triggered the change: `draw`, `slide`, `resize`, `clear`, `keyboard`, `host`, `api`, `editor`, or `provider`. `clear` is emitted when a selection is cleared (including via `setSelection(null)` or user clear). |
| `dataId` | `data.id` of the dataset the selection belongs to. |
| `windowChanged` | `true` only when the range actually changed, including a clear and the reset caused by loading new data while a range was active. `false` for data-only updates that did not change the range (for example `setData` while no range existed). |

- Loading new data resets the selected window. Data changes emit `windowChanged: false` with source `api`/`host`/`editor`/`provider` when no range was cleared; provider loads emit source `provider` and `windowChanged: true` if a range was active.
- The context key `vscodeTimeline.hasSelection` stays synced with whether a window is selected.

### Listener behavior and read-only contract

- Listener fan-out iterates a snapshot: listeners added during an emission are not called for that event; listeners removed during an emission are still called once for that event.
- Each listener is isolated: a throwing listener is caught, logged, and does not propagate into the controller or abort the API call that triggered the event.
- Every returned object (`getData()`, event data/items, `ShowResourcesResult.data`) is a shared internal reference — treat all returned objects as **read-only**. The only defensive copies are the fresh range from `getSelection()` and the fresh item array from `getSelectedItems()`.

### Consumer pattern: filter your own data by the window

Subscribe **first**, then read `getSelection()` once, then render. Reading before subscribing can miss a change between the two calls. Filter only when `windowChanged` is `true`, and clear the filter when `range === null`.

```ts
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
const unsubscribe = timeline.onDidChangeSelection(({ range, windowChanged }) => {
    if (windowChanged) {
        renderWindow(range);
    }
});
renderWindow(timeline.getSelection());
```

To set the window programmatically: `timeline.setSelection({ start: 1, end: 2 })` (seconds); `timeline.setSelection(null)` clears it.

## Data-provider extension point

Register a provider to let Timeline draw data from your own resources. Timeline performs no file I/O or format parsing; the provider reads, parses, and converts resources to numeric seconds.

### Registration

```ts
const disposable = timeline.registerDataProvider({
    id: 'example.gpx',
    displayName: 'GPX tracks',
    canHandle(resources) {
        return resources.length > 0 && resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx'));
    },
    provideData(resources, context) {
        // read + parse; return { title, items } (id/domain/sourceUri optional)
    }
});
context.subscriptions.push(disposable);
```

- `registerDataProvider` validates at runtime and throws `Error` with deterministic messages (no state change, no event): `Timeline data provider must be an object.`, `Timeline data provider requires a non-empty id.`, `Timeline data provider requires a non-empty displayName.`, `Timeline data provider requires a canHandle function.`, `Timeline data provider requires a provideData function.`, `Timeline data provider "<id>" is already registered.`
- `id` and `displayName` are trimmed; ids are exact and case-sensitive. Registration order is preserved.
- The returned `vscode.Disposable` is idempotent and removes only that registration (safe after registry/API disposal). Contributing extensions push it into their own `context.subscriptions`.
- `canHandle`/`provideData` are called as methods on the provider object, so `this` works.
- `getDataProviders()` and `onDidChangeDataProviders` listeners receive fresh `{ id, displayName }` snapshots (fresh array and objects per call/listener); mutating a snapshot does not affect registry state. Provider listeners are snapshot-iterated with per-listener exception isolation; a throwing listener is logged and does not stop others or throw out of `register`/dispose.
- Unregistering a provider keeps already displayed data untouched and does not cancel an in-flight `showResources` call (the captured provider finishes under normal rules). Registration metadata snapshots are retained for in-flight calls across unregister and cleared on disposal.
- **Activation caveat:** `showResources` only sees providers registered in the current session. A contributing extension must be **active** (its own contributed command activates it) before calling `showResources`; generic callers cannot auto-discover providers from inactive extensions.

### Provider data normalization

- Result `sourceKind` is forced to `'provider'`; contributed `sourceKind`/`provider` values are ignored. `provider` is the registered trimmed `{ id, displayName }` snapshot.
- `title`: contributed non-blank title, otherwise `provider.displayName`.
- `id`: contributed non-blank id, otherwise `provider:<providerId>:<resolved resource strings joined by ','>`.
- `sourceUri`: contributed non-blank value, otherwise the first resource URI string when exactly one resource was supplied (none for multiple resources unless contributed).
- `domain`: valid contributed `{ start, end }` (finite, `start < end`) is preserved; otherwise `domain` is omitted and derived from item extents.
- `items`: minimal items may omit `id`/`label`/`lane` — `normalizeTimelineData` supplies deterministic IDs, `Item N`, and `Events`; only numeric seconds `start`/`end` are required. Malformed items are dropped; reversed item ranges are swapped; duplicate IDs are made unique; valid `color`/`category`/`sourceLine`/`sourceUri` are preserved.
- Provider metadata appears only on provider data (`api.setData` forces `sourceKind: 'api'` and drops it).
- Invalid contributed shape or throwing reads throw internally and surface as `{ status: 'error', message: 'Provider "<id>" returned invalid timeline data.' }`; zero valid items surfaces as `{ status: 'error', message: 'Provider "<id>" returned no valid timeline items.' }`. No exception escapes `showResources`.

### `showResources(resources, options?)`

Deterministic state machine:

1. **Validate input first (even after API disposal).** `resources` must be an array. Empty returns `{ status: 'unhandled' }` without canceling any active call. Each element must be a non-null, non-array object with a callable `toString` returning a string (probed once, cached). Malformed input returns `{ status: 'error', message: 'Invalid resources passed to showResources.' }` without canceling any active call. Invalid `options` (non-object/array) are treated as omitted; `providerId` is used only when it is a string (non-string treated as omitted; empty string is a defined unknown id); only `options.reveal === false` disables reveal.
2. **Concurrency (single shared surface, last-writer-wins).** For a valid non-empty request: after disposal return `{ status: 'cancelled' }` without invoking a provider. Otherwise supersede every not-yet-applied in-flight call (their token is canceled and they resolve `{ status: 'cancelled' }`), then mark the new call active before provider lookup. A newer valid `showResources` or `api.setData`, and any host/editor data load, cancels all not-yet-applied calls so a late provider result never overwrites newer data. `setSelection`/`clearSelection` do not supersede. A call becomes non-cancellable once it applies data.
3. **Provider selection.** Take a registration-order snapshot at call start (providers added/removed during the call do not affect it; providers removed mid-call remain candidates). If `options.providerId` is a string, look up that exact id (no trimming, case-sensitive): unknown id returns `{ status: 'error', message: 'Unknown Timeline data provider "<id>"' }`; a named provider skips `canHandle`. Otherwise iterate the snapshot, awaiting `canHandle` once per provider with a fresh copy of the full resource array, and take the first truthy result. `canHandle` exceptions/rejections are logged as `[provider:<id>] canHandle failed: <detail>` and treated as `false`; they stop silently when the call was canceled. If none match: `{ status: 'cancelled' }` when canceled, else `{ status: 'unhandled' }`. No fallback to another provider if the selected provider's `provideData` fails.
4. **Invocation.** Each `provideData(resourcesCopy, context)` gets a fresh shallow copy of the call-start resource snapshot and a fresh `{ cancellationToken, log }`; provider mutations of its array cannot affect other calls or later providers, and caller mutation after invocation has no effect. `context.log(message)` coerces non-strings via `String(value)` inside try/catch and writes `[provider:<id>] <text>`; an unprintable value logs `[provider:<id>] [unprintable log message]`. Logging never throws or affects results. Cancellation checks run before/after each `canHandle` and before `provideData`.
5. **Cancellation is cooperative.** Each call owns its own `CancellationTokenSource`, canceled flag, and request id; a provider that ignores the token (or never settles `canHandle`) keeps only its own call pending — newer calls proceed. A superseded/canceled call returns `{ status: 'cancelled' }`; late results and late errors (including rejected `canHandle`/`provideData` and malformed data) are ignored without logging, revealing, or applying data. Providers should observe `context.cancellationToken`.
6. **Errors.** A thrown/rejected `provideData` (when not canceled) is logged as `[provider:<id>] provideData failed: <detail>` and returns `{ status: 'error', message: 'Timeline data provider "<id>" failed: <detail>' }`. After the post-await cancellation check, malformed contributed data or zero valid items returns `{ status: 'error', message: error.message }` and logs `[provider:<id>] <error.message>`. Any other unexpected exception is caught, logged best-effort as `[provider:<id>] <detail>` (or `Timeline showResources failed: <detail>` when no provider is selected), and returns `{ status: 'error', message: <detail> }`. `showResources` never rejects. In all error/unhandled/canceled cases current data, selection, and notice stay unchanged. `<detail>` means `error instanceof Error ? error.message : String(error)`.
7. **Success.** After the post-await cancellation check and normalization, cancellation is checked once more immediately before applying. The call is marked applied (non-cancellable), then provider data is applied with source `provider` (resets selection/viewport/notice, emits data/selection events with source `provider` while a previously active range emits `windowChanged: true`), then the Timeline view is revealed unless `options.reveal === false` and the injected reveal is awaited. Once applied, superseding or API disposal during reveal still returns `{ status: 'shown', data }`; reveal is not skipped, and a reveal failure is logged as `[provider:<id>] reveal failed: <detail>` but still returns `shown`.

`ShowResourcesResult` statuses: `shown` (with `data`), `unhandled` (no provider matched), `cancelled` (superseded, API disposed, or token canceled), `error` (with `message`).

### Coexistence with `followEditorSelection`

`vscodeTimeline.followEditorSelection` (default `true`) parses the active editor selection. Existing intended behavior: provider data is left untouched while the active editor selection is empty or unparseable, but a parseable active editor selection replaces provider data when following is enabled (an editor-origin load also supersedes in-flight `showResources` calls). Tests and provider flows should set `followEditorSelection` to `false` or clear editor selections to isolate provider data.

## Quick-start: an external GPX provider extension

This is an **external pattern**, not code in this repository. Timeline never parses GPX; the GPX extension owns parsing, commands, and menus.

### Manifest (`package.json` of the GPX extension)

```jsonc
{
    "contributes": {
        "commands": [
            {
                "command": "exampleGpx.showInTimeline",
                "title": "Show GPX in Timeline"
            }
        ],
        "menus": {
            "explorer/context": [
                {
                    "command": "exampleGpx.showInTimeline",
                    "when": "resourceExtname == .gpx",
                    "group": "navigation"
                }
            ]
        }
    },
    "extensionDependencies": ["local.vscode-timeline"]
}
```

`extensionDependencies` ensures Timeline activates first. The GPX extension owns its own command and menu; Timeline's `package.json` has no GPX-specific commands.

### Provider registration on activation

```ts
import * as vscode from 'vscode';
import type {
    ContributedTimelineItem,
    TimelineApi,
    TimelineDataProvider
} from './timelineApiTypes';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const gpxProvider: TimelineDataProvider = {
        id: 'example.gpx',
        displayName: 'GPX tracks',
        canHandle(resources) {
            return resources.length > 0 && resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx'));
        },
        async provideData(resources, providerContext) {
            const items: ContributedTimelineItem[] = [];
            for (const uri of resources) {
                if (providerContext.cancellationToken.isCancellationRequested) {
                    break;
                }
                providerContext.log(`Reading ${uri.toString()}`);
                const bytes = await vscode.workspace.fs.readFile(uri);
                if (providerContext.cancellationToken.isCancellationRequested) {
                    break;
                }
                // Parse GPX with this extension's own code; convert timestamps to numeric seconds.
                // id/label/lane may be omitted; only start/end are required.
                items.push(...parseGpxToTimelineItems(new TextDecoder().decode(bytes), uri.toString()));
            }
            return { title: 'GPX Tracks', items };
        }
    };

    const timeline = await vscode.extensions
        .getExtension<TimelineApi>('local.vscode-timeline')
        ?.activate();
    if (timeline && timeline.apiVersion === 1) {
        context.subscriptions.push(timeline.registerDataProvider(gpxProvider));
    }

    context.subscriptions.push(
        vscode.commands.registerCommand('exampleGpx.showInTimeline', async (uri?: vscode.Uri) => {
            const targets = collectGpxUris(uri);
            if (targets.length === 0) {
                void vscode.window.showInformationMessage('Select one or more GPX files.');
                return;
            }
            if (!timeline || timeline.apiVersion !== 1) {
                void vscode.window.showErrorMessage('Timeline 0.7.0 or newer is required.');
                return;
            }
            const result = await timeline.showResources(targets);
            if (result.status === 'error') {
                void vscode.window.showErrorMessage(result.message);
            } else if (result.status === 'unhandled') {
                void vscode.window.showWarningMessage('No Timeline provider handled the selected resources.');
            }
        })
    );
}
```

Notes:

- Multi-URI handling: `resources` is the full selection; each URI is read and converted, and items from all files are aggregated into one dataset.
- GPX `<time>` values are ISO-8601 strings: `Date.parse(timeText) / 1000` converts to numeric seconds (guard `Number.isNaN` before pushing an item).
- Register the provider once on activation with the disposable in `context.subscriptions` (not inside the command, which would throw a duplicate-id error on later invocations); the command then reuses the active registration.
- The command calls `timeline.showResources(selectedUris)` with default options (`reveal: true`, awaited) and handles `shown`, `unhandled`, `cancelled`, and `error`. A caller that wants to avoid stealing focus can pass `{ reveal: false }`.

## Lifecycle and post-disposal behavior

Disposing the API handle (for example when Timeline deactivates) cancels all not-yet-applied in-flight `showResources` calls (applied calls awaiting reveal still return `shown`), disposes the provider registry and listeners, and leaves displayed data/selection unchanged. After disposal:

- `registerDataProvider` throws `Error('Timeline API has been disposed.')`.
- `getDataProviders()` returns `[]`; `onDidChange*` subscriptions return inert disposables and never fire.
- `showResources` validates input first: empty returns `{ status: 'unhandled' }`, malformed returns `{ status: 'error', message: 'Invalid resources passed to showResources.' }`, valid non-empty returns `{ status: 'cancelled' }` without invoking providers.
- `setData`/`clearSelection` are no-ops; `setSelection` returns `false`; `reveal()` resolves without focusing the view.
- `getData`/`getSelection`/`getSelectedItems` remain readable. Disposal is idempotent.

Logging is best-effort: a disposed or throwing output channel never turns a provider result into an error or rejects `showResources`.

## Offline and dependency notes

- Timeline is fully offline: no runtime network requests, telemetry, CDN assets, or production dependencies. Provider extensions should follow the same offline-first approach.
- This API is additive: existing `TimelineApi` members and `TimelineData`/`TimelineItem` fields are unchanged. `apiVersion` is `1`.
