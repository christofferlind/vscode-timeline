# Implementation Plan: Extension Service for Time-Window Sharing and Contributed Timeline Data

Status: Complete
Last updated: 2026-12-28
Repository: `local.vscode-timeline`
Audience: the implementing LLM and the sub-agents it spawns
Source of truth: this document

## 0. Mandatory execution model (sub-agent orchestration)

You are the coordinator. **You MUST delegate implementation to sub-agents** using your sub-agent/task delegation tool. Do not implement all work packages serially yourself. Spawn one sub-agent per work package (WP0–WP4) and act as reviewer/integrator in WP5.

### Required sub-agent roster and order

| Phase | Sub-agent name | Work package | Depends on | Exclusive file ownership |
| --- | --- | --- | --- | --- |
| 1 | `contracts` | WP0 | none | `src/shared/timelineTypes.ts`, `src/shared/protocol.ts`, `src/shared/sourceLabel.ts` (new), `src/services/apiTypes.ts` (new), `src/services/dataValidation.ts`, `src/services/statusText.ts`, `src/webview/main.ts`, `src/test/unit/protocol.test.ts`, `src/test/unit/providerData.test.ts` (new), `src/test/unit/services.test.ts` (only if edits fit under 600 lines) |
| 2a | `registry` | WP1 | WP0 | `src/services/dataProviderRegistry.ts` (new), `src/test/unit/dataProviderRegistry.test.ts` (new) |
| 2b | `api` | WP2 | WP1 | `src/services/api.ts`, `src/services/timelineApiCore.ts` (new), `src/extension.ts`, `src/timeline/timelineController.ts`, `src/test/unit/timelineApiCore.test.ts` (new), `src/test/unit/timelineApiCoreShowResources.test.ts` (new), `src/test/unit/timelineControllerProvider.test.ts` (new), additional new `src/test/unit/timelineApiCore*.test.ts` files if needed to stay under 600 lines, `src/test/unit/timelineController.test.ts` (only if edits fit under 600 lines) |
| 3 (parallel edits) | `integration-tests` | WP3 | WP2 | `src/test/integration/extensionApi.test.ts` (new), `src/test/integration/dataProviders.test.ts` (new), additional new `src/test/integration/*.test.ts` files if needed to stay under 600 lines, `src/test/testUtils/integrationHelpers.ts` |
| 3 (parallel edits) | `docs-version` | WP4 | WP2 | `README.md`, `package.json`, `package-lock.json`, `docs/extension-api.md` (new) |
| 4 | coordinator (you) | WP5 | all | integration fixes and final verification |

Rules for every sub-agent:

- Read `AGENTS.md` and this plan before editing.
- Edit only files you own. If you find a defect in a file owned by another work package, report it to the coordinator; do not edit that file.
- Follow `AGENTS.md`: strict TypeScript, no `any` (use `unknown` plus type guards), no `@ts-ignore`, multi-line guard clauses, semicolons, no unnecessary comments, files under 600 lines, no new production dependencies, no commits/pushes/packaging.
- Unit tests must run under plain Mocha with **no runtime `vscode` import** in unit-tested modules; use type-only imports from `vscode` where needed.
- Implementation sub-agents write unit tests for their own behavior and run `npm run compile`, `npm run lint`, and `npm run test` before reporting.
- Report: changed files with `wc -l`, commands run and results, open risks, defects found in other WPs.
- Never edit `CHANGELOG.md`.
- Never edit this plan file; the coordinator owns it. Report progress, findings, and deviations to the coordinator.

Coordinator duties: run an explicit phase gate after each sub-agent report — personally run `npm run compile` and `npm run test` (serially, never concurrent with another build) before dispatching the next phase and record the result in section 8; do not rely on sub-agent reports alone. Launch WP3 and WP4 after WP2 reports (see the concurrency rule below); review all diffs; fix small integration issues directly or spawn a focused follow-up sub-agent for larger fixes; run the full WP5 verification; ask the user the changelog question before finalizing.

**Concurrency and file-size cautions:**

- `npm run compile`, `npm run clean:test`, `npm run test`, and `npm run test:vscode` all share `out/` and the single extension-host test instance. Never run them concurrently across parallel sub-agents. WP3 owns the `npm run test:vscode` run. WP4 must not apply its `package.json`/`package-lock.json` edits until WP3's verification runs are complete: `packageContributions.test.ts` runs inside WP3's `npm run test` and asserts version sync, so a half-applied bump causes spurious failures. WP4 may draft `README.md`/`docs/extension-api.md` in parallel and must wait until WP3's runs finish before running its own `npm run compile`/`npm run test` (or the coordinator runs those commands in WP5). Editing files in parallel is fine; running builds/tests is not.
- Several existing files are close to the 600-line limit: `src/test/unit/services.test.ts` is 582 lines, `src/test/unit/timelineController.test.ts` is 597 lines, `src/test/integration/timeline.test.ts` is 598 lines, and `src/webview/main.ts` is 556 lines. Add new tests in the new unit test files listed above; do not push existing test files over 600 lines. Never edit `timeline.test.ts` (not owned by any WP).

### Living plan document (mandatory continuous updates)

The coordinator **MUST keep this file continuously updated while implementing**, not only at the end:

1. Before starting each phase or sub-agent, set the top `Status:` line to `In progress` and update `Last updated: YYYY-MM-DD` in the header.
2. When a sub-agent starts, set its row in section 8 to `in_progress` with the start date.
3. When a sub-agent reports, immediately update its row in section 8 with status, changed files with line counts, tests run/results, and any defects or decisions. Update `Last updated:` at the same time.
4. If implementation reveals a necessary clarification or contract change, write it into the relevant section of this file and record it under "Deviations & decisions" in section 8 before starting dependent work; pass the update to dependent sub-agents. Do not let the document silently diverge from the code.
5. After each verification command, record the result in the section 8 verification log. Before finalizing, mark all work packages complete, update the top `Status:` line to `Complete`, and ensure the progress log, deviations, verification log, and changelog decision are filled in.
6. Sub-agents never edit this file; the coordinator records their reports. Keep updates concise and factual.
7. Keep this file under 600 lines (the verification log enforces it): keep section 8 rows one-line and factual, and compress superseded deviation entries when adding new ones instead of growing the file unboundedly.

## 1. Goal and non-goals

### Required outcomes

1. **Time-window service for other extensions.** Any other extension can obtain the currently selected time window from this extension and subscribe to changes, then independently decide whether and how to filter its own data by that window.
2. **Data-contribution extension point.** Any other extension can register a data provider that converts one or more resources (for example, one or more GPX files) into timeline data. The Timeline extension core must contain **no GPX-specific code**; a separately written GPX extension must be able to make the Timeline draw a timeline from GPX files through the public contract.
3. **Consistent UI.** Provider data and programmatic selection changes update every dependent surface: webview title/source label, canvas, overview, Points pane, status bar, `vscodeTimeline.hasSelection` context key, editor line markers, and API events.

### Non-goals

- Do not implement a GPX parser or a GPX extension in this repository. Implement only the generic provider contract and prove it with a fake provider in tests. README may show an illustrative external GPX extension snippet.
- Do not add production dependencies, network access, or CDN resources.
- Do not rename or remove existing `TimelineApi` members or existing `TimelineData`/`TimelineItem` fields. All public API changes are additive.
- Do not add GPX-specific commands or menus to this extension's `package.json`. A contributing extension owns its own commands and menus and calls this extension's API.
- Do not change existing timeline rendering, interactions, editor-selection parsing, or sample-trace behavior.
- Do not clear an already displayed dataset when its provider unregisters.
- Do not edit `CHANGELOG.md` without explicit user confirmation.

## 2. Current state (read before editing)

- `src/extension.ts`: `activate()` creates a `TimelineController`, status bar, markers, selection sync, output channel, and a `TimelineApi` via `createTimelineApi`, then returns the API. This returned object **is** the service other extensions retrieve with `vscode.extensions.getExtension('local.vscode-timeline')?.activate()`. `context.subscriptions` currently pushes the output channel before the API handle.
- `src/services/api.ts`: `TimelineApi` already has `setData`, `getData`, `getSelection`, `getSelectedItems`, `clearSelection`, `onDidChangeData`, `onDidChangeSelection`, and `reveal`. `onDidChangeSelection` fires with `{ range, items, source }` on both data and range changes. There is no API version, no programmatic `setSelection`, and no data-provider registry.
- `src/shared/timelineTypes.ts`: `TimelineItem` has `id`, `label`, `lane`, `start`, `end`, optional `color`, `category`, `sourceLine`, `sourceUri`. `TimelineData` has `id`, `title`, `items`, optional `domain`, `sourceUri`, and `sourceKind: 'sample' | 'selection' | 'api' | 'empty'`.
- `src/timeline/timelineController.ts`: owns `data`, `range` (the selected time window), `viewport`, and `notice`. `ChangeOrigin` is `'host' | 'webview' | 'api' | 'editor'`. `setData` resets range and viewport. `setRange` clamps to the data domain and **sets the range to `null` when `clampRangeToDomain` returns `null`** (no positive overlap); `setSelection` must validate input before pre-clamping (so reversed ranges are not normalized) and ignore no-overlap input instead of passing it to `setRange`.
- `src/services/dataValidation.ts`: `normalizeTimelineData` validates item fields, dedupes IDs, swaps reversed ranges, defaults labels to `Item N` and lanes to `Events`, and preserves valid optional fields. It drops unknown fields and **does not synthesize `domain`** (effective domain is derived later by `getDataDomain`).
- `src/services/statusText.ts` and `src/webview/main.ts`: map `sourceKind` to subtitle/source labels (`Sample trace`, `Editor selection`, `Extension API`, `No data`).
- `src/services/traceParser.ts` and `src/adapters/*`: internal text-selection parsers (`jsonTraceAdapter`, `lineTraceAdapter`). They are not part of the public API and are not the extension point for file/resource formats such as GPX.
- `src/timeline/editorSelectionSync.ts`: replaces data with parseable active editor selections (including API/provider data) on editor events; API/provider data is left alone when the active selection has no parseable items. Provider/selection integration tests must set `followEditorSelection` to `false` or clear the active editor selection to isolate their data.
- Tests: unit tests in `src/test/unit/*.test.ts` run under plain Mocha and must not import `vscode` at runtime. Integration tests run in VS Code and get the API via `getApi()` in `src/test/testUtils/integrationHelpers.ts`. Near-limit files: `services.test.ts` 582, `timelineController.test.ts` 597, `timeline.test.ts` 598, `webview/main.ts` 556, `README.md` 404; keep every file under 600 lines.
- Version is `0.6.0`; `packageContributions.test.ts` enforces that `package.json` and both version locations in `package-lock.json` stay in sync.

## 3. Frozen public contract

### 3.1 Service access and versioning

Other extensions access the service through the extension's returned API:

```ts
const extension = vscode.extensions.getExtension<TimelineApi>('local.vscode-timeline');
const api = await extension?.activate();
```

No global singleton, activation event, or extra command is needed: `Extension.activate()` triggers activation on demand and returns the same object. A contributing extension may declare `"extensionDependencies": ["local.vscode-timeline"]` in its own manifest so Timeline activates first. Add `readonly apiVersion: 1` to `TimelineApi`. Export all public types from `src/services/api.ts` (preserving existing import paths and existing exports `createTimelineApi`, `CreateTimelineApiOptions`, `TimelineApiHandle`) and re-export them from `src/extension.ts` with type-only re-exports: every API type in 3.2 (`TimelineApi`, `TimelineSelectionEvent`, `TimelineDataProviderContext`, `ContributedTimelineItem`, `ContributedTimelineData`, `TimelineDataProvider`, `ShowResourcesOptions`, `ShowResourcesResult`, `TimelineDataProviderInfo`) plus shared names used in signatures (`TimeRange`, `TimelineItem`, `TimelineData`, `TimelineSourceKind`, `RangeChangeSource`), so consumers can copy one complete type block. Value exports (`activate`, `createTimelineApi` at its existing path) stay where they are; `apiTypes.ts` stays type-only. Programmatic `activate()` works despite `activationEvents` only listing the view.

### 3.2 Types

Additions/changes in `src/shared/timelineTypes.ts`:

```ts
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
```

Additions in `src/shared/protocol.ts`:

```ts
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
```

Also add `'provider'` to the internal `RANGE_CHANGE_SOURCES` set so `isRangeChangeSource` accepts it (exporting the set is not required; the webview never emits `provider`). `RangeChangeSource` remains the type for both host and webview sources.

New file `src/services/apiTypes.ts` (type-only `vscode` imports; no runtime `vscode` import):

```ts
import type * as vscode from 'vscode';
import type {
    TimeRange,
    TimelineData,
    TimelineDataProviderInfo,
    TimelineItem
} from '../shared/timelineTypes.js';
import type { RangeChangeSource } from '../shared/protocol.js';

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

`ContributedTimelineItem` keeps provider authoring minimal: `id`, `label`, and `lane` are optional because `normalizeTimelineData` supplies deterministic IDs, `Item N`, and `Events`; only `start`/`end` (seconds) are required. `provideData` may return a plain `{ items }` object and omit `title`, `id`, `domain`, and `sourceUri`. `apiTypes.ts` imports only types; `api.ts` re-exports all these names plus the shared data types.

### 3.3 Time-window (selection) semantics

- The "time window" is the existing selected range owned by `TimelineController.range`. All times are numeric seconds. `null` means no window is selected. Overlap is inclusive of endpoints, matching existing `itemsInRange` behavior.
- `getSelection()` returns a fresh copy of the current window or `null`; `getSelectedItems()` returns a fresh array of overlapping items in `itemsInRange` order (start, end, id; item objects are shared references). All other returned objects (`getData()`, event data payloads, `ShowResourcesResult.data`) are shared internal references: consumers must treat every returned object as read-only, and the API performs no defensive copies beyond the fresh range/array copies stated here.
- `onDidChangeSelection(listener)` fires whenever data changes or the range changes (same trigger as today) with the enriched event:
  - `range`: current selected window or `null`.
  - `items`: selected items for that range.
  - `source`: what triggered the change; user interactions (`draw`, `slide`, `resize`, `clear`, `keyboard`), `host`, `api`, `editor`, or `provider`.
  - `dataId`: `event.snapshot.data.id` of the dataset the selection belongs to.
  - `windowChanged`: `true` only when the range actually changed (including clear and the reset caused by loading new data); `false` for data-only updates that did not change the range (for example a `setData` while no range existed).
- `setSelection(range)`:
  - `null` clears the selection, equivalent to `clearSelection()` (source `clear`). `undefined`, non-objects, throwing property reads, NaN/Infinity, equal ends, and reversed ranges are ignored with no state change or event; only exact `null` clears.
  - Validate before clamping: for non-null input, snapshot `start`/`end` inside `try/catch` and require `isTimeRange` (finite numbers, `start < end`) first, because `clampRangeToDomain` normalizes reversed ranges and would otherwise accept them. Only then compute `clamped = clampRangeToDomain(snapshot, controller.getDomain())`; if `clamped` is `null` (no positive overlap), ignore the call and preserve the existing selection. Never pass an unvalidated range to `controller.setRange`, because `clampRangeToDomain` would normalize it and `setRange` clears on no overlap.
  - Apply a valid clamped range with controller origin `api` and source `api`. It updates every UI surface and emits the selection event. Setting an equal range (including after clamping) is a no-op with no event.
  - Empty data has derived domain `{ start: 0, end: 1 }`; a range overlapping it is accepted with zero selected items.
  - Returns `true` when the input was accepted — a valid range applied or already equal, or exact `null` (idempotent clear) — and `false` when the input was ignored (malformed, throwing property read, or no positive overlap); after API disposal it is a no-op and returns `false`. Ignored input is observable without comparing `getSelection()`.
- Deliberate asymmetries to preserve and document: reversed *item* ranges are swapped during normalization, but reversed *window* input to `setSelection` is rejected; equality/no-op detection uses `rangesEqual`'s small relative tolerance (`1e-12` of the span), so near-identical ranges are no-ops without events.
- `clearSelection()` behavior is unchanged (no event when already `null`). Data changes emit `windowChanged: false` with source `api`/`host`/`editor`/`provider` when no range was cleared; loading new data while a range is active resets the range and emits `windowChanged: true` (source `provider` for provider loads).
- `api.setData(data)` wraps input reads/normalization in `try/catch`: malformed/throwing input is a no-op (no supersede, data/selection change, or event); successful normalization forces `sourceKind: 'api'`, defaults title to `Timeline API`, drops provider metadata, then supersedes not-yet-applied `showResources` calls before applying.
- Loading new data resets the selected window as today; when loaded through a provider, the emitted source is `provider`.
- The Timeline extension does not filter other extensions' data. Consumers subscribe to `onDidChangeSelection` first, then read `getSelection()` once, then render (reading before subscribing can miss a change between the two calls); they filter their own data, for example only when `windowChanged === true`, clearing the filter when `range === null`. Existing context key `vscodeTimeline.hasSelection` remains synced as before.

### 3.4 Data-provider registration and `showResources`

- `registerDataProvider(provider)`:
  - Validates at runtime without leaking `TypeError`: non-array object with non-empty trimmed `id`, non-empty trimmed `displayName`, callable `canHandle`, callable `provideData`; wrap property access in guards/try-catch. Store provider objects plus trimmed metadata snapshots (keyed by provider identity, retained across unregister, cleared on dispose) in registration order; ids are exact/case-sensitive. Invalid providers and duplicate trimmed ids throw `Error` with deterministic messages (`Timeline data provider must be an object.`, `Timeline data provider requires a non-empty id.`, `Timeline data provider requires a non-empty displayName.`, `Timeline data provider requires a canHandle function.`, `Timeline data provider requires a provideData function.`, `Timeline data provider "<id>" is already registered.`) and do not change state or fire events.
  - Returns an idempotent `vscode.Disposable` (remove only that registration; safe after registry/API disposal). Call `canHandle`/`provideData` as methods on the provider object so `this` works.
  - `getDataProviders()` and every `onDidChangeDataProviders` listener receive fresh `{ id, displayName }` snapshots (fresh array/objects per call/listener); mutating a snapshot must not mutate registry state. Listeners fire synchronously after successful register/unregister with the new list; disposing a listener stops it.
  - Contributing extensions are responsible for pushing the registration disposable into their own `context.subscriptions`.
- `showResources(resources, options?)` state machine (deterministic order):
  1. **Validate input first (even after API disposal).** `resources` must be an array. Empty returns `{ status: 'unhandled' }` without canceling any active call. Each element must be a non-null, non-array object with a callable `toString`; probe it once in try/catch and require a string result, caching the resolved strings in the call record for default id/sourceUri in `buildData` (no second `toString()` call, so side effects or a later throw cannot diverge). Guard index/property reads and treat any throw as malformed. Malformed input returns `{ status: 'error', message: 'Invalid resources passed to showResources.' }` without canceling any active call. Read `options` defensively in try/catch (non-array object only): invalid options are treated as omitted; use `providerId` only when `typeof === 'string'` (otherwise treat as omitted; an empty string is a defined unknown id); only `options.reveal === false` disables reveal.
  2. For a valid non-empty request, if the API is disposed return `{ status: 'cancelled' }` without invoking a provider. Otherwise supersede every not-yet-applied in-flight call from this API (set their per-call canceled flag, cancel their tokens; each call keeps its own source to dispose on settle), assign a new request id/token source, and mark the new call active **before** provider lookup. API disposal cancels all not-yet-applied in-flight calls, not just the newest. The timeline is a single shared surface and concurrent calls are last-writer-wins across all extensions and host/editor loads: a valid newer `showResources` or `api.setData`, and any controller `dataChanged` with origin `'host'`/`'editor'` (host/editor loads), cancels every not-yet-applied `showResources` call through the same cancellation path so a late provider result never overwrites newer data. A call's own provider-origin apply is not canceled. `setSelection`/`clearSelection` do not supersede. A call becomes non-cancellable once it applies data (see step 7).
  3. **Provider selection:** take a registration-order snapshot (provider objects plus trimmed metadata) when provider selection starts, before any await; providers registered/unregistered after that snapshot do not affect the call, and providers unregistered mid-call remain candidates for that call. If `options.providerId` is a string, look up that exact id (no trimming, case-sensitive) in the same snapshot. Unknown id returns `{ status: 'error', message: 'Unknown Timeline data provider "<id>"' }`; an explicitly named provider skips `canHandle`. Otherwise iterate the snapshot, call `await canHandle([...resourcesSnapshot])` once with a fresh shallow array copy per provider and the full resource list, and take the first truthy result; pass a cancellation predicate checked before each provider and immediately after each await so a canceled call stops and returns `{ status: 'cancelled' }` without calling more providers. `canHandle` exceptions/rejections are logged as `[provider:<id>] canHandle failed: <detail>` and treated as `false` (continue), except after cancellation (ignore silently). If none match, return `{ status: 'cancelled' }` when canceled, else `{ status: 'unhandled' }`. Do not fall back to another provider when the selected provider's `provideData` fails.
  4. After selection, check cancellation before calling `provideData`; if canceled return `{ status: 'cancelled' }`. Give each invocation its own fresh shallow copy of the call-start resource snapshot (`[...resourcesSnapshot]`) and call `provideData(resourcesCopy, context)` with a fresh `{ cancellationToken, log }`, so a provider mutating its array cannot affect other calls or later providers and caller mutation after invocation has no effect. `context.log(message)` coerces (`typeof value === 'string' ? value : String(value)`) inside try/catch and writes `[provider:<id>] <text>` through the injected best-effort logger; if coercion itself throws, it writes `[provider:<id>] [unprintable log message]`. Logging must never throw or affect results.
  5. Cancellation is cooperative: each call owns a `vscode.CancellationTokenSource`, a per-call canceled flag, and request id; never read token state after its source is disposed. Check both flag/id and `token.isCancellationRequested` immediately after each await (`canHandle`, `provideData`) and before normalizing/logging provider results or applying data. A provider that ignores the token (or never settles `canHandle`) keeps only its own call pending; newer calls proceed. Dispose each call's own source at most once in `finally`; API disposal cancels all not-yet-applied calls and disposes their active sources (a call that already applied data settles via step 7). A superseded/canceled call returns `{ status: 'cancelled' }`; late results and late errors (including rejected `canHandle`/`provideData` and malformed contributed data) are ignored without logging, revealing, or applying data. Providers receive the token and should observe it.
  6. **Errors:** a thrown/rejected `provideData` (when not canceled) is logged as `[provider:<id>] provideData failed: <detail>` and returns `{ status: 'error', message: 'Timeline data provider "<id>" failed: <detail>' }`; no exception escapes. After the post-await cancellation check, malformed contributed data, throwing property reads during sanitization, or zero valid items after normalization returns `{ status: 'error', message: error.message }` and is logged as `[provider:<id>] <error.message>`. Any other unexpected exception is caught, logged best-effort as `[provider:<id>] <detail>` when a provider is selected (else `Timeline showResources failed: <detail>`), and returns `{ status: 'error', message: <detail> }` so `showResources` never rejects. In all error/unhandled/canceled cases current data, selection, and notice stay unchanged. In every message and log template in this section, `<detail>` means `error instanceof Error ? error.message : String(error)`.
  7. **Success:** normalize per section 3.5 (after the post-await cancellation check), check cancellation again immediately before applying, mark the call applied/remove it from cancellation targets, call `controller.setData(data, { origin: 'provider', notice: null })` (resets selection/viewport/notice and emits data/selection events with source `provider`), then await the injected reveal unless `options.reveal === false` inside try/catch and return `{ status: 'shown', data }`. Once `controller.setData` is called the call is non-cancellable: superseding or API disposal during reveal still returns `{ status: 'shown', data }`, reveal is not skipped, and a reveal failure is logged as `[provider:<id>] reveal failed: <detail>` but still returns `shown`.
  - `context.cancellationToken` is canceled by a newer valid `showResources` call, competing `api.setData`/host/editor data replacement, or API disposal, but never after data has been applied. `showResources` never throws for provider/input failures. The core performs no file I/O and no format parsing; providers own reading, parsing, and converting resources.
  - **DX/activation note:** `showResources` only sees providers registered in the current session. A contributing extension must be active (its own contributed command activates it) before calling `showResources`; generic callers cannot auto-discover providers from inactive extensions. Document this in the consumer guide.

### 3.5 Normalization of contributed data

- `sourceKind` is forced to `'provider'`; `sourceKind` and `provider` from contributed runtime input are ignored. `provider` is set to the registered provider's trimmed `{ id, displayName }`.
- `title`: contributed non-blank title, otherwise `provider.displayName`. `id`: contributed non-blank id, otherwise `provider:${provider.id}:${resolvedResourceStrings.join(',')}` using the step-1 cached strings (or guarded `toString()` for direct registry calls). `sourceUri`: contributed non-blank value, otherwise `resolvedResourceStrings[0]` when exactly one resource was supplied (none for multiple resources unless contributed).
- `domain`: valid contributed `{ start, end }` with finite `start < end` is preserved; otherwise omit `domain` from normalized data and let effective domain be derived from item extents by `getDataDomain` (do not fabricate a `domain` property).
- `items`: normalized with existing `normalizeTimelineData` rules (malformed items dropped, missing IDs/labels/lanes become deterministic defaults, reversed ranges swapped, duplicate IDs made unique, `color`/`category`/`sourceLine`/`sourceUri` preserved when valid). `ContributedTimelineItem` makes `id`/`label`/`lane` optional at the type level.
- `normalizeTimelineData(input: unknown, defaults?)`: extend defaults with `provider?: TimelineDataProviderInfo`; accept `'provider'` in `isSourceKind`; resolve provider metadata as a fresh snapshot only when both trimmed `id` and `displayName` are non-empty strings: use the input provider if fully valid, else the defaults provider if fully valid, else omit (no partial merge across sources); include the snapshot only when the resulting `sourceKind === 'provider'`. Thus `api.setData` (which forces `sourceKind: 'api'`) can never attach provider metadata. `DataProviderRegistry.buildData` sanitizes contributed input (top-level non-array record; only known top-level fields copied; items array shallow-copied; spoofed `sourceKind`/`provider` ignored), guards contributed property reads with try/catch (throwing getters are treated as malformed data), passes provider defaults/metadata, and never mutates the contributed object.
- Malformed contributed input (non-record/array, non-array `items`, or throwing reads) throws `Error('Provider "<id>" returned invalid timeline data.')`; zero valid items throws `Error('Provider "<id>" returned no valid timeline items.')`. `buildData(provider, resources, contributed, resourceStrings?)` resolves default id (`resourceStrings.join(',')` when supplied, else `resources.map(uri => uri.toString()).join(',')`) and default sourceUri (single `resourceStrings[0]` / single resource) using the step-1 cached strings when supplied so `toString()` is not called twice; direct calls resolve via try/catch and throw `Error('Provider "<id>" returned invalid timeline data.')` on failure. Provider metadata comes from the registry's registered trimmed `{ id, displayName }` snapshot keyed by provider identity (retained across unregister so in-flight calls keep it, cleared on registry dispose), never re-read from provider fields; direct calls with an unregistered provider derive a complete trimmed snapshot defensively in try/catch (throw invalid data if missing/throwing).

### 3.6 UI and labels

- Provider data flows through the existing controller, so webview canvas/overview/Points pane, status bar, context key, and editor markers update automatically. Resetting selection on provider load clears editor markers and sets `hasSelection` false.
- Implement the label rule once in new pure `src/shared/sourceLabel.ts` (`formatSourceLabel(data): string`) shared by host and webview (included in `tsconfig.webview` via `src/shared/**/*.ts`). For `sourceKind === 'provider'`, return `Extension: <trimmed displayName>` when `data.provider?.displayName` is a non-blank string, otherwise `Extension data`; keep existing labels (`Sample trace`, `Editor selection`, `Extension API`, `No data`) and `Timeline` fallback unchanged.
- Extend `WebviewTestState` with optional `sourceLabel?: string` (when present, reject non-string values; absence is valid), populate it in the webview test-state handler using `formatSourceLabel(data)`, and assert the actual rendered provider label in integration tests. Existing test fixtures remain valid because the field is optional.
- No new commands, menus, settings, or `package.json` contributions are required in the Timeline extension.
- Editor-selection coexistence is existing, intended behavior: `EditorSelectionSync` leaves provider data untouched while the active editor selection is empty or unparseable, while a parseable active selection can still replace provider data when `vscodeTimeline.followEditorSelection` is enabled. Do not change either behavior; document the second in the consumer guide (WP4).

### 3.7 Lifecycle

- Provider registration persists for the lifetime of the Timeline API object or until the returned disposable is disposed. Unregistering a provider leaves already displayed data untouched and does not cancel an in-flight `showResources` call (the captured provider may finish under normal cancellation/error rules). Registration disposables are idempotent and safe after API/registry disposal. During register/unregister, commit state first, iterate a listener snapshot, catch per-listener exceptions, log them via the registry's safe logger as `Timeline data provider listener failed: <detail>`, and continue notifying remaining listeners; a throwing listener must not throw out of `register` or the disposer.
- API event listeners are isolated the same way: `onDidChangeData`/`onDidChangeSelection` fan-out iterates a snapshot of the current listener set (listeners added during emission are not called for that event; removed listeners in the snapshot are still called once), catches each listener's exception, logs it via the safe logger as `Timeline API listener failed: <detail>`, and continues notifying remaining listeners; a throwing consumer must never propagate into the controller's emit loop or abort the API call that triggered the event.
- Disposing the API handle (`createTimelineApi` handle) cancels every not-yet-applied in-flight call and disposes its cancellation source (applied calls awaiting reveal settle via step 7), disposes the registry (clearing providers/listeners/metadata and firing nothing further), controller subscription, and event emitters. After disposal: `registerDataProvider` throws `Error('Timeline API has been disposed.')`, `getDataProviders()` returns `[]`, `onDidChange*` subscriptions return inert disposables and never fire, `showResources` returns `{ status: 'cancelled' }` for valid non-empty input without invoking providers while empty/malformed input still returns `unhandled`/`error` per step 1, `setData`/`setSelection`/`clearSelection` are no-ops (`setSelection` returns `false`), `reveal()` resolves without invoking the injected reveal, and displayed data/selection remain unchanged; `getData`/`getSelection`/`getSelectedItems` remain readable. Disposal is idempotent.
- Logging is best-effort: wrap `log` calls in try/catch so a disposed or throwing output channel can never turn a provider result into an error or reject `showResources`. In `extension.ts`, pass a logger that checks a disposed flag and wraps `outputChannel.appendLine` in try/catch; do not rely on `context.subscriptions` disposal order to keep the channel alive.
- Implementation note (non-contractual): all API/provider/`showResources`/disposal logic lives in a pure `src/services/timelineApiCore.ts` module with an injected cancellation-source factory, `reveal`, and logger; `src/services/api.ts` is a thin VS Code adapter. This keeps the frozen public behavior unchanged while making the state machine, event enrichment, and API disposal fully unit-testable under plain Mocha.

## 4. Work packages

### WP0 — Contracts, source kind, and labels (sub-agent `contracts`)

Own only: `src/shared/timelineTypes.ts`, `src/shared/protocol.ts`, `src/shared/sourceLabel.ts` (new), `src/services/apiTypes.ts` (new), `src/services/dataValidation.ts`, `src/services/statusText.ts`, `src/webview/main.ts`, `src/test/unit/protocol.test.ts`, `src/test/unit/providerData.test.ts` (new), `src/test/unit/services.test.ts` (only tiny edits; file is at 582 lines).

1. Apply shared type changes in section 3.2: `TimelineDataProviderInfo`, `TimelineData.provider`, `'provider'` source kind, `'provider'` range change source plus `RANGE_CHANGE_SOURCES` (internal set updated, not necessarily exported); add optional `sourceLabel?: string` to `WebviewTestState` and validate it as a string when present.
2. Create `src/services/apiTypes.ts` with exact public types from 3.2 (`ContributedTimelineItem`, `ContributedTimelineData`, etc.); use only `import type * as vscode from 'vscode'` (no runtime `vscode`) so it is plain-Mocha safe. Do **not** modify `api.ts` or `extension.ts`; old API remains until WP2. Until WP2, `TimelineSelectionEvent` is intentionally defined twice — the old 3-field version in `api.ts` and the enriched version in `apiTypes.ts`; WP2 removes the local `api.ts` definition, and reviewers must not flag the transitional duplicate.
3. Create `src/shared/sourceLabel.ts` with pure `formatSourceLabel(data)` implementing section 3.6 (trim provider displayName; existing labels/fallback unchanged; `provider` with blank/absent displayName → `Extension data`). Use it from `formatDataSubtitle` and `webview/main.ts` (remove the local map); populate `sourceLabel` in the webview test-state response.
4. Update `normalizeTimelineData`: widen first param to `unknown` (runtime already validates; existing callers still compile), accept `'provider'` in `isSourceKind`, add optional `provider?: TimelineDataProviderInfo` to defaults, validate/trim provider metadata as a complete `{ id, displayName }` pair (input fully valid, else defaults fully valid, else omit; no partial merge), and include it only when resulting `sourceKind === 'provider'` (so `setData` cannot attach provider metadata).
5. Tests: `protocol.test.ts` accept `'provider'` source and optional string `sourceLabel` (accept absent, reject non-string); new `providerData.test.ts` covers provider subtitles/`formatSourceLabel` (displayName trim, blank/absent metadata, existing labels/fallback), provider normalization preserve/trim, partial-invalid input falls back to defaults/omits, non-provider drop, and `services.test.ts` existing assertions remain green (keep edits tiny or avoid editing it). Run compile/lint/test; `wc -l` every edited/new file (<600).

Acceptance: compiles with old API still working; new types/shared label helper exist; unit tests pass.

### WP1 — Pure data-provider registry (sub-agent `registry`)

Own these files only: `src/services/dataProviderRegistry.ts` (new), `src/test/unit/dataProviderRegistry.test.ts` (new).

Implement a pure module with **no runtime `vscode` import** (type-only `import type * as vscode from 'vscode'` is allowed; do not use `vscode.EventEmitter`). Use plain `Set`/`Map` and return `{ dispose(): void }` objects that structurally satisfy `vscode.Disposable`.

Required exports and signatures:

```ts
export type ProviderLog = (message: string) => void;

export interface DataProviderRegistryOptions {
    log?: ProviderLog;
}

export class DataProviderRegistry {
    constructor(options?: DataProviderRegistryOptions);
    register(provider: TimelineDataProvider): vscode.Disposable;
    get(providerId: string): TimelineDataProvider | undefined;
    list(): readonly TimelineDataProviderInfo[];
    onDidChange(listener: (providers: readonly TimelineDataProviderInfo[]) => void): vscode.Disposable;
    findProvider(
        resources: readonly vscode.Uri[],
        isCancelled?: () => boolean
    ): Promise<TimelineDataProvider | null>;
    buildData(
        provider: TimelineDataProvider,
        resources: readonly vscode.Uri[],
        contributed: unknown,
        resourceStrings?: readonly string[]
    ): TimelineData;
    dispose(): void;
}
```

Implementation requirements:

- `register`: runtime validation/duplicate-id rejection per 3.4 with the exact messages there and without leaking `TypeError` (guard/try-catch property reads; provider must be a non-array object); store provider objects plus trimmed id/displayName snapshots keyed by provider identity (metadata survives unregister so in-flight calls keep it; cleared on dispose), duplicate ids checked exact/case-sensitive after trimming; commit state, then iterate a listener snapshot with per-listener try/catch (log `Timeline data provider listener failed: <detail>` via safe log, continue); returned disposer is idempotent, removes only that registration (an old disposer after re-registering the same id must not remove the new registration), and is safe after disposal; throw `Error('Timeline data provider registry has been disposed.')` after `dispose()`. Invalid/duplicate registration changes no state and emits nothing.
- `get`: exact id lookup or `undefined` (also after dispose). `list`: fresh `{ id, displayName }` copies in registration order. `onDidChange`: synchronous plain listener set; fresh snapshot array/objects per listener; returned disposer removes listener (idempotent) and is inert after dispose; after dispose `onDidChange` returns an inert disposable and fires nothing; listener iteration uses a snapshot so add/remove during emission is deterministic; listener errors do not stop other listeners.
- `findProvider`: registration-order snapshot; before each provider and immediately after each awaited `canHandle` check optional `isCancelled` and return `null` immediately when true; await `canHandle([...resources])` once with a fresh shallow copy of the full array per provider (method receiver preserved; one provider mutating its array cannot affect later candidates); caught errors are ignored silently when canceled, otherwise logged via injected `log` as `[provider:<id>] canHandle failed: <detail>` and treated as `false`; log wrappers must not throw; first truthy result or `null`.
- `buildData`: validate `contributed` is a non-array record with `items` array (use type guards and try/catch around all reads, never `TypeError` or escaped getter exceptions); extract only known contributed fields (ignore spoofed `sourceKind`/`provider`), shallow-copy `items`; use provided `resourceStrings` when length matches `resources` (never calling `toString()` again), otherwise resolve resource strings with guarded `toString()`; resolve provider metadata from the stored registration snapshot by provider identity (never re-reading provider fields), falling back for unregistered direct calls to a defensively validated complete trimmed pair; build sanitized candidate with defaults from 3.5 (title/id/sourceUri/provider/domain rules), call `normalizeTimelineData` with defaults; throw `Error('Provider "<id>" returned invalid timeline data.')` for malformed shape/throwing reads/throwing resource `toString()` and `Error('Provider "<id>" returned no valid timeline items.')` for zero items. Do not mutate contributed objects.
- `dispose`: clear providers/listeners/metadata; `list()` is empty, `get` returns `undefined`, `findProvider` returns `null`, `onDidChange` subscriptions become inert, `register` throws; idempotent; a provider disposer called after dispose is a no-op and fires nothing.
- Unit tests (fake URI helper cast to `vscode.Uri`, no `any`): order/snapshot immutability per listener; listener error caught/logged/other listeners still run; listener add/remove during emission snapshot behavior; invalid/duplicate exact-message errors with no state/event; idempotent unregister/listener firing/disposer after dispose and old disposer after re-register not removing the new registration; `get`; `findProvider` sync/async/first-wins/`this`/throw logged and skipped/no match, pre-canceled and mid-`canHandle` cancellation, per-provider resource array mutation isolation; `buildData` defaults (title/id/provider/sourceUri/one vs multi resource), supplied `resourceStrings` avoid a second `toString()` and mismatched length falls back, registered metadata snapshot used after provider mutation/unregister, forced `sourceKind` and provider metadata (spoofed contributed values ignored), minimal items missing id/label/lane, domain preserved vs omitted, invalid items dropped/deduped, sourceUri preserved, malformed input/zero-item/throwing-getter/invalid-`toString` errors, post-dispose `get`/`onDidChange` inert, listener log throwing safe.

Run `npm run compile`, `npm run lint`, `npm run test`; `wc -l` (<600).

Acceptance: pure registry fully unit-tested without extension host; no runtime `vscode` import.

### WP2 — Public API, pure API core, and activation wiring (sub-agent `api`)

Own only: `src/services/api.ts`, `src/services/timelineApiCore.ts` (new), `src/extension.ts`, `src/timeline/timelineController.ts`, `src/test/unit/timelineApiCore.test.ts` (new), `src/test/unit/timelineApiCoreShowResources.test.ts` (new), `src/test/unit/timelineControllerProvider.test.ts` (new), additional new `src/test/unit/timelineApiCore*.test.ts` files if needed to stay under 600 lines (same allowance as WP3), `src/test/unit/timelineController.test.ts` (only tiny edits; file is at 597 lines).

1. **Pure API core** — `src/services/timelineApiCore.ts` (new; **no runtime `vscode` import**; type-only `import type * as vscode from 'vscode'` allowed; plain listener sets returning structural `{ dispose(): void }` instead of `vscode.EventEmitter`):
   - Export `CancellationSource` (`{ readonly token: vscode.CancellationToken; cancel(): void; dispose(): void }`), `CreateTimelineApiCoreOptions` (`{ controller: TimelineController; createCancellationSource: () => CancellationSource; reveal: () => Thenable<void>; log?: (message: string) => void }`), `TimelineApiHandle` (`{ api: TimelineApi; dispose(): void }`), and `createTimelineApiCore(options): TimelineApiHandle`.
   - Implement the complete `TimelineApi` behavior from 3.2–3.7: `apiVersion: 1`; `setData` guarded input reads/normalization in try/catch (malformed/throwing input is a no-op with no supersede/state/event; successful normalization forces `'api'`, defaults title `'Timeline API'`, drops provider metadata) then superseding not-yet-applied `showResources` calls before applying; `getData`/`getSelection`/`getSelectedItems`; `setSelection` validation order (snapshot `start`/`end` in try/catch, `isTimeRange` before `clampRangeToDomain` so reversed ranges are rejected, no-overlap ignore preserving active range, equal no-op, source rules, boolean returns `false` for ignored/throwing input and post-disposal); `clearSelection`; selection event enrichment (`dataId`, `windowChanged`); data/selection listener sets with snapshot iteration (unsubscribe-safe, disposed listeners inert, per-listener exception isolation and logs per 3.7); safe best-effort logger; provider registry wiring (`registerDataProvider`, `getDataProviders`, `onDidChangeDataProviders`), plus controller-subscription cancellation of not-yet-applied `showResources` calls on competing `dataChanged` events with origin other than `'provider'` (host/editor loads; `api.setData` also supersedes explicitly before applying; own provider apply not canceled); the exact `showResources` state machine/order/messages/cancellation/resource-copying/metadata-snapshot behavior in 3.4–3.5 (including validation-first post-disposal ordering, post-await cancellation check before normalization/logging, applied calls non-cancellable during awaited reveal, log-coercion fallback, unexpected-exception message); and all disposal invariants in 3.7 (`reveal()` resolves no-op after dispose). Behavior must be identical to section 3; this is an internal extraction, not a contract change.
   - Reuse `TimelineController`, `DataProviderRegistry`, `normalizeTimelineData`, `clampRangeToDomain`, and `isTimeRange`; only cancellation-source creation (and `reveal`/`log`) is injected so production uses a real `vscode.CancellationTokenSource` and unit tests use a fake. Resource strings resolved once at validation are passed to `registry.buildData(..., resourceStrings)`; each `canHandle`/`provideData` call gets a fresh shallow copy of the call-start resource snapshot.
   - Cancellation bookkeeping: each not-yet-applied call holds its own canceled flag, request id, and `CancellationSource` in a set. The cancellation predicate checks the flag/id first and short-circuits before reading `token.isCancellationRequested`, so a disposed token is never read. Immediately before applying normalized provider data, remove the call from the cancellation set/mark it applied so its own apply and superseding/disposal during awaited reveal cannot cancel it; check cancellation after every await before normalization/logging. Dispose each call's source at most once via a per-call guarded helper; `finally` disposes the call's own source and removes the call from the set. API disposal sets all remaining flags, cancels not-yet-applied calls, disposes their active sources, clears the set, and is idempotent.
2. **Thin `src/services/api.ts` adapter**: replace local types with type-only imports/re-exports from `./apiTypes.js` and shared type re-exports (`TimeRange`, `TimelineData`, `TimelineItem`, `TimelineSourceKind`, `TimelineDataProviderInfo`, `RangeChangeSource`), preserving existing import paths and exports `createTimelineApi`, `CreateTimelineApiOptions`, `TimelineApiHandle` (re-export the `TimelineApiHandle` type from core). Add optional `log?: (message: string) => void` to `CreateTimelineApiOptions`, treat a non-function `log` as absent, wrap it in a no-op safe logger (try/catch, never throws), and delegate to `createTimelineApiCore({ controller, createCancellationSource: () => new vscode.CancellationTokenSource(), reveal, log: safeLog })`. No state-machine, registry, selection, or event logic remains in `api.ts`.
3. `src/extension.ts`: re-export all public API/shared types from `./services/api.js` (list in 3.1); pass a safe output-channel logger (track a disposed flag, wrap `appendLine` in try/catch so late logs cannot throw) to `createTimelineApi`; keep commands/context/disposal behavior unchanged.
4. `src/timeline/timelineController.ts`: add `'provider'` to `ChangeOrigin`; map provider origin to source `'provider'` in `setData` and `defaultRangeSource` (non-null provider-origin range); preserve all other behavior.
5. **Unit tests (plain Mocha, no runtime `vscode`; fake `CancellationSource`/token and structural fake URI objects; real `TimelineController`):**
   - `timelineApiCore.test.ts`: `apiVersion` and API shape; `setData` forced `'api'`, default title `'Timeline API'`, provider metadata dropped, guarded malformed/throwing-getter input is a no-op (no supersede/event/state change), normalization happens before superseding in-flight calls; `getSelection`/`getSelectedItems` fresh copies/order; `setSelection` valid/clamped, invalid `undefined`/non-object/throwing-getter/NaN/Infinity/equal/reversed/out-of-domain preserving an active range (proving validation precedes `clampRangeToDomain`), only exact `null` clears, `setSelection(null)` matching `clearSelection()`, equal/no-op repeats, empty-data derived domain, boolean returns (true applied/already-equal/exact null, false ignored); event `range`/`items`/`source`/`dataId`/`windowChanged` for data-only while `null`, active-range reset, provider/editor/host/api sources; listener snapshot iteration (add/remove during emission deterministic), unsubscribe, per-listener exception isolation (throwing listener caught/logged as `Timeline API listener failed: <detail>`, remaining listeners still run, no propagation into the triggering API call); post-disposal behavior (mutators no-op, `setSelection` returns false, subscriptions inert, `registerDataProvider` throws `Error('Timeline API has been disposed.')`, getters readable, `showResources` valid non-empty cancelled without invoking providers while `[]` returns unhandled and malformed returns error, `reveal()` resolves without invoking injected reveal, idempotent dispose).
   - `timelineApiCoreShowResources.test.ts`: provider register/list/snapshot immutability/watch events/duplicate and invalid exact-message errors/listener error isolation/unregister-keeps-data and keeps metadata snapshot for in-flight calls; `showResources` malformed/empty resource validation (cache toString probe, no second call), options handling (`providerId` snapshot/exact/case-sensitive, non-string omitted, `reveal === false`), explicit provider vs `canHandle` scan order/throw/log, per-provider/per-call resource array isolation, single/multi-resource normalization defaults, spoofed `sourceKind`/`provider` ignored, minimal items, domain preserved/omitted, malformed/zero-item errors with state intact, `provideData` throw exact error/log, unexpected-exception exact message/log, `context.log` coercion fallback, reveal awaited and failure still `shown`, logging never throws; cancellation/superseding before/after each await (`api.setData` and host/editor-origin controller data changes supersede an in-flight call the same way: token canceled, result `cancelled`, late result/error ignored without logging; own provider apply not canceled), post-await cancellation wins over malformed result (returns cancelled, no log), superseding/API disposal during awaited reveal still returns `shown`, late resolve/reject ignored, unregister mid-call candidate snapshot, hung provider call does not block a newer call, in-flight cancellation on API disposal, and `showResources` never rejects.
   - `timelineControllerProvider.test.ts`: provider `setData` (source, range reset `rangeChanged`, data event fields, range null/no-range case) and provider-origin `setRange`/`defaultRangeSource`; keep existing `timelineController.test.ts` unchanged/passing (or tiny edits under 600 lines).
   - Keep every new file under 600 lines; run `npm run compile`, `npm run lint`, `npm run test`; `wc -l` all changed/new files.

Acceptance: `activate()` returns the full `TimelineApi` backed by the pure core + thin adapter; existing API tests compile/pass; pure core unit tests cover all API/provider/`showResources`/cancellation/disposal branches; provider failures never reject `showResources`; superseded calls cancel/ignore; disposal cancels pending work; no runtime `vscode` import in `timelineApiCore.ts` or the new unit tests.

### WP3 — Integration tests (sub-agent `integration-tests`)

Own only: new `src/test/integration/extensionApi.test.ts`, new `src/test/integration/dataProviders.test.ts`, additional new `src/test/integration/*.test.ts` files if needed to stay under 600 lines (for example splitting cancellation/concurrency or selection-event tests), and `src/test/testUtils/integrationHelpers.ts` if a shared helper is genuinely needed. Do not edit production source; report defects to the coordinator.

Use real `vscode` and `getApi()`; drive webview via existing `vscodeTimeline._test.*` helpers and `waitFor`. Follow existing integration test patterns: focus view and wait for webview ready in `suiteSetup`, reset state with `vscodeTimeline.loadSampleTrace`/`clearData`, dispose subscriptions/providers and clear editor selections in cleanup/teardown, restore `followEditorSelection` to its prior value (default `true`) in teardown, assert `getWebviewLogs` stays clean where appropriate. Keep each test file < 600 lines. WP2's pure-core unit tests cover the state-machine branches in depth; still include the integration cases below to prove the real VS Code adapter, activation/disposal wiring, and all user-visible surfaces. Existing selection-event assertions in `src/test/integration/timeline.test.ts` (not owned; do not edit) must still pass with the enriched event fields.

`extensionApi.test.ts` must cover:

- `apiVersion === 1` and presence of new methods (`setSelection`, provider methods).
- Selection service: subscribe to `onDidChangeSelection`; `api.setSelection({ start, end })` clamps to the domain, returns `true`, emits event with expected `range`, selected `items`, `source: 'api'`, `dataId`, `windowChanged: true`; webview state range/context (`timelineHasSelection`) and status bar reflect it; `getSelection()`/`getSelectedItems()` agree. Use API data whose items carry `sourceUri`/`sourceLine` matching a visible opened document; assert `_test.getMarkedLines` shows selected lines and clears on `setSelection(null)`.
- Invalid `setSelection` inputs (NaN/Infinity, equal endpoints, reversed range, out-of-domain, `undefined`, throwing getter) are ignored with no state/event and return `false` (valid calls return `true`); start with an active range and assert out-of-domain and reversed input preserve it (does not clear); `setSelection(null)` clears matching `clearSelection()`; repeated equal/no-change ranges do not emit.
- Event fields: data-only change while range is `null` emits `windowChanged: false`; loading new data while a range is active resets it and emits `windowChanged: true`; `dataId` matches current dataset; source values `api`/`host`/`provider` where applicable. `api.setData` carrying provider metadata drops it (forced `sourceKind: 'api'`); malformed `api.setData` (throwing getter) is a no-op with no events.
- Consumer-style filtering: subscriber filters a local list by `range` (only on `windowChanged`), updates on window changes, and restores all records when `range === null` (proves external use case).

`dataProviders.test.ts` must cover:

- Provider lifecycle: register fake providers (sync/async), list order and metadata snapshots (mutating snapshots safe), `onDidChangeDataProviders` events, duplicate id and malformed provider throw (deterministic messages), disposable unregisters/fires event, double dispose and old disposer after re-register safe, unregistering keeps displayed data. Clean up every registration/subscription in `try/finally`/teardown; reset sample in `setup`/`suiteTeardown`; disable `followEditorSelection` or clear editor selections to prevent editor sync from overwriting provider data.
- Success path: register a fake GPX-like provider (URI path check, no real GPX parser) that records resources, calls `context.log('...')`, and handles one or multiple `.gpx` URIs; pass two URIs with `{ reveal: false }` (and include at least one call with default reveal to cover both reveal branches); assert provider received both URIs; result `{ status: 'shown', data }`; normalized data per 3.5 (`sourceKind: 'provider'`, trimmed provider metadata, title/id/sourceUri, supplied domain preserved or omitted+derived, minimal items get default id/label/lane); spoofed contributed `sourceKind`/`provider` ignored; `api.getData()` matches; webview state `dataId`/range cleared/`sourceLabel: 'Extension: GPX tracks'`; status bar text and `timelineHasSelection === false`; markers cleared; selection event source `provider` when a range was active before loading.
- Provider selection/errors: explicit `providerId` selects named provider; unknown `providerId` error message; no match `unhandled`; non-string `providerId` option treated as omitted (falls back to `canHandle` scanning); `canHandle` rejection logged/falls through to next; `provideData` throw returns exact error and leaves previous data/selection/notice intact; invalid/empty contributed data returns error; `showResources([])` unhandled; malformed resources (string/primitive element, non-array, throwing `toString`) error; empty/invalid call does not cancel an active call.
- Cancellation/concurrency with deferred promises: starting a second valid call cancels the first token; first resolves `{ status: 'cancelled' }` and does not overwrite the second call's shown data; superseding while the first call awaits `canHandle` stops it without calling `provideData`/further providers and returns cancelled. `api.setData` and host data replacement (`vscodeTimeline.loadSampleTrace`/`clearData`) while a call awaits `provideData` supersede it the same way (token canceled, first result `cancelled`, provider result not applied, newer host data retained); an editor-selection load does the same (set `followEditorSelection` true and use a parseable selection, then restore). (API handle disposal is unit-tested in WP2's pure core; integration tests cover real provider cancellation and extension wiring.)
- Run `npm run compile` and `npm run test:vscode`; capture/stream full extension-host output and inspect for errors, warnings, stack traces, and `[provider:` logs. Negative tests intentionally emit documented `[provider:<id>] ...` lines (canHandle/provideData failures, malformed data, unprintable log); note the expected lines per test so any other `[provider:` output is investigated/fixed. Also run `npm run lint` and `npm run test`. Report source defects with exact failures.

Acceptance: new integration tests pass against the implementation; full integration output inspected and clean; files under 600 lines.

### WP4 — Documentation and version metadata (sub-agent `docs-version`)

Own only: `README.md`, `package.json`, `package-lock.json`, and new `docs/extension-api.md` (use it to keep README concise). Do not edit `CHANGELOG.md` or source files.

1. Bump `version` in `package.json` from `0.6.0` to `0.7.0` (minor, backward-compatible). Update `package-lock.json` root `version` and `packages[""].version` to `0.7.0`. Do not touch dependencies.
2. Update `README.md` (`wc -l README.md` < 600) and create `docs/extension-api.md` with the complete API reference/quick-start so an external LLM can copy types and implement a provider without reverse-engineering source:
   - Update version header/footer (footer is currently stale at `0.3.0`). Deduplicate the two large inline type blocks in README (Types and Example) to save space and keep them consistent; link to `docs/extension-api.md` for full copy-paste declarations (including `ContributedTimelineItem` optional id/label/lane, `TimelineSourceKind`, `RangeChangeSource`, `TimelineSelectionEvent`, provider types, `ShowResourcesResult`).
   - Features: replace "Three data sources" with all sources including provider-contributed data (e.g. a separate GPX extension); add public time-window service, provider extension point, and `apiVersion`.
   - Usage/Extension API: document generic `getExtension<TimelineApi>('local.vscode-timeline')?.activate()`, optional `extensionDependencies`, `apiVersion` plus runtime `api?.apiVersion === 1` check for consumers that may load before Timeline 0.7.0, new methods and semantics from section 3 (seconds, inclusive overlap, `windowChanged`/`dataId`, validate-before-clamp `setSelection` rejecting reversed/throwing input and preserving active range, `setSelection` returns false after disposal, deterministic provider selection with call-start snapshot, exact error/statuses/messages and deterministic registration errors, cooperative cancellation including hung-provider limitation, reveal default true and awaited, applied calls returning `shown` if superseded/disposed during reveal, post-disposal inert methods (`setSelection` false, `reveal()` resolved no-op, validation-first `showResources` empty/malformed ordering), malformed `api.setData` no-op, provider disposal/unregister keeps displayed data and registration metadata, registered-provider visibility/activation caveat, core format-agnostic, subscribe-before-read pattern, single-shared-surface last-writer-wins concurrency (newer `showResources`, `api.setData`, and host/editor loads supersede in-flight calls; `setSelection`/`clearSelection` do not), resource array isolation, read-only returned-data contract, listener snapshot + exception isolation, `followEditorSelection` interaction with provider data, `source: 'clear'` as a possible selection-event source, reversed-window asymmetry and `rangesEqual` tolerance). Note provider metadata only on provider data, domain omitted/derived when not contributed, and non-string `providerId`/invalid options treated as omitted.
   - Consumer example: copy-paste listener filter on `windowChanged` with `range === null` reset (section 5).
   - External GPX-provider quick-start: manifest guidance (`contributes.commands`, `menus['explorer/context']`, `extensionDependencies` on Timeline), provider registration on activation with disposable in `context.subscriptions`, `canHandle`/`provideData` with cancellation checks, `context.log`, minimal `ContributedTimelineItem` fields, GPX timestamp -> numeric seconds (`Date.parse(...)/1000`), multi-URI handling, own command calling `showResources(selectedUris)` and handling `shown`/`unhandled`/`cancelled`/`error`; state Timeline does not parse GPX and snippet is an external pattern, not code in this repo.
   - Project structure: add `src/shared/sourceLabel.ts`, `src/services/apiTypes.ts`, `src/services/dataProviderRegistry.ts`; remove stale statements; preserve offline/no-production-dependencies statements.
3. Verify `packageContributions.test.ts` still sees synchronized versions; run `npm run compile`, `npm run lint`, `npm run test` only after WP3's runs finish (shared `out/`). Check `wc -l README.md` < 600 and `docs/extension-api.md` < 600.

Acceptance: README + `docs/extension-api.md` accurately document the frozen contract and make external provider/consumer implementation copy-paste easy; version 0.7.0 everywhere; tests pass; no CHANGELOG edit.

### WP5 — Coordinator integration and final verification (main agent)

1. Review all sub-agent reports/diffs; verify section 3 exactness, owned files only, no GPX-specific code in `src/`, no production deps, `src/test/integration/timeline.test.ts` unchanged, and new tests actually exercise changed branches. If a fix is substantial, spawn a focused follow-up sub-agent; small integration fixes may be done directly.
2. Run all verification commands yourself **serially** (never concurrently with another build/test): `npm run compile`, `npm run lint`, `npm run clean:test`, `npm run test`, `npm run test:coverage`, `npm run test:vscode` with captured/streamed extension-host output inspected for extension-related errors, warnings, stack traces, and unexpected `[provider:` logs (negative tests' documented expected `[provider:` lines noted per test) even when tests pass; fix root causes. `wc -l` every changed source/test file, `README.md`, `docs/extension-api.md`, and this plan (< 600 lines).
   - Coverage note: c8 unit coverage covers the pure modules (`dataValidation`, `sourceLabel`, `dataProviderRegistry`, `timelineController`, status labels, and `timelineApiCore`: API selection/events, provider lifecycle, `showResources` state machine/cancellation, and API disposal). `src/services/api.ts` and `extension.ts` are thin runtime-`vscode` adapters; confirm their wiring is covered by integration tests plus code review. Confirm every new pure-module branch is unit-tested and every user-visible API/provider flow is integration-tested; API-handle disposal is directly unit-tested in the core, with only the extension subscription wiring left to code review/integration.
3. Manual `AGENTS.md` review: strict types, no `any`/`@ts-ignore`, multi-line guards, no unnecessary comments, no production dependencies, no commit/push/package; `sourceLabel` shared between host/webview; optional `ContributedTimelineItem` fields match normalization defaults. Confirm post-disposal behavior (inert mutators/subscriptions, `setSelection` false, `reveal()` resolved no-op, validation-first `showResources` results, throwing `registerDataProvider`), `setSelection` validate-before-clamp/throwing-getter handling, guarded `setData`, in-flight cancellation bookkeeping (per-call flag/id/CTS set; host/editor/api supersede; applied-during-reveal returns shown), resource array copying, provider metadata snapshot, listener snapshots, and defensive `options`/resource/getter validation are covered by `timelineApiCore*.test.ts`; verify `api.ts` only injects the real CTS factory + safe logger and `extension.ts` wires the safe output logger.
4. Confirm UI sync with test evidence: provider data and `setSelection` update webview (including `sourceLabel`), status bar text, Points pane/`itemsInRange`, context key (`timelineHasSelection`), editor markers, and API events; selection clears markers and resets `hasSelection`; status tooltip provider label covered by unit tests.
5. Verify version `0.7.0` in `package.json`/`package-lock.json`, README + `docs/extension-api.md` accuracy/examples (copy-paste types, optional item fields, external activation caveat), and that no `CHANGELOG.md` edit occurred without confirmation.
6. **Changelog rule:** Before finalizing, ask the user whether `CHANGELOG.md` should be updated. Do not edit unless confirmed; if confirmed follow `AGENTS.md` (last tag via `git describe --tags --abbrev=0`, review commits/diff, concise non-technical entry under `0.7.0`). If non-interactive, leave `CHANGELOG.md` untouched and ask in the final response.
7. Final response: summarize service/provider additions, external DX improvements, verification results, remaining caveats (if any; API-handle disposal and state-machine branches are unit-tested in the pure core, with only thin adapter/extension wiring left to integration/code review), and ask the changelog question if unresolved.

## 5. Reference consumer patterns (for README and test intent)

```ts
// External extension A: listen to the selected time window and filter own data.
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

```ts
// External extension B: contribute GPX support without changing Timeline core.
const gpxProvider: TimelineDataProvider = {
    id: 'example.gpx',
    displayName: 'GPX tracks',
    canHandle(resources) {
        return resources.length > 0 && resources.every((uri) => uri.path.toLowerCase().endsWith('.gpx'));
    },
    async provideData(resources, context) {
        const items: ContributedTimelineItem[] = [];
        for (const uri of resources) {
            if (context.cancellationToken.isCancellationRequested) {
                break;
            }
            context.log(`Reading ${uri.toString()}`);
            const bytes = await vscode.workspace.fs.readFile(uri);
            // Parse GPX with this extension's own code; convert timestamps to numeric seconds.
            // id/label/lane may be omitted; only start/end are required.
            items.push(...parseGpxToTimelineItems(new TextDecoder().decode(bytes), uri));
        }
        return { title: 'GPX Tracks', items };
    }
};

const extension = vscode.extensions.getExtension<TimelineApi>('local.vscode-timeline');
const timeline = await extension?.activate();
if (timeline) {
    context.subscriptions.push(timeline.registerDataProvider(gpxProvider));
    // In the GPX extension's own Explorer context-menu command:
    const result = await timeline.showResources(resourceUris);
    if (result.status === 'error') {
        void vscode.window.showErrorMessage(result.message);
    } else if (result.status === 'unhandled') {
        void vscode.window.showWarningMessage('No Timeline provider handled the selected resources.');
    }
}
```

DX notes for the docs: declare `"extensionDependencies": ["local.vscode-timeline"]` (optional but ensures Timeline activates first) and contribute the provider extension's own command/menu; `showResources` only sees providers whose extensions are active, so a generic caller must not expect inactive provider extensions to be auto-discovered. Consumers that may load before Timeline 0.7.0 should guard with `api?.apiVersion === 1`. Keep the copy-paste type declarations in `docs/extension-api.md` complete and in sync with section 3.2.

## 6. Edge-case test checklist

Ensure tests exercise: empty/malformed resources (non-array, string/primitive/array element, missing callable or throwing/non-string `toString`, cached `toString` probe); invalid/non-object `options`, non-string `providerId` treated as omitted; unknown explicit provider; no matching provider; duplicate/invalid provider registration with no state/event and exact messages; listener snapshot immutability, add/remove during emission, listener throwing caught/logged, safe `log`; sync/async `canHandle`; per-provider resource array mutation isolation; `canHandle` throwing logged and skipped, late rejection after cancellation silently ignored; `provideData` throwing with exact error/state intact; malformed/empty contributed data and throwing contributed getters; post-await cancellation winning over late malformed result without logging; unexpected-exception exact message/log; `context.log` coercion fallback; spoofed contributed `sourceKind`/`provider` ignored; minimal contributed items missing `id`/`label`/`lane`; single/multi-resource default id/sourceUri and supplied resource strings; domain supplied vs omitted/derived; multi-resource aggregation; provider metadata snapshot after mutation/unregister, labels (trimmed/blank fallback) in status tooltip and webview `sourceLabel`; partial-invalid provider metadata drops/falls back without merging; selection reset and `windowChanged` true/false; invalid/`undefined`/throwing-getter/out-of-domain/equal/reversed `setSelection` (validation before clamp, preserving active range); `setSelection(null)`; repeated no-op selection; empty-data derived domain behavior; unregister keeping displayed data/metadata and not cancelling in-flight call; old disposer after re-register; superseding calls/host/editor/`api.setData` cancelling previous token/late result ignored; cancellation between `canHandle` candidates and during `provideData`; superseding/disposal during awaited reveal returning shown; hung provider not blocking newer call; API disposal cancelling pending work and inert post-disposal methods (`setSelection` false, `reveal()` resolved no-op, validation-first `showResources`) unit-tested in `timelineApiCore*.test.ts` (thin adapter/extension wiring reviewed); malformed `api.setData` no-op; cancellation predicate never reading a disposed token; logger throwing/disposed channel safe; webview/status/Points/context/markers synced after provider data and `setSelection`; editor markers cleared on selection clear; API data/selection listener snapshot + exception isolation; `setData` superseding an in-flight `showResources` call; `setSelection` boolean return values.

## 7. Definition of done

- External extensions can read/subscribe to the selected time window (with `windowChanged`/`dataId`) and optionally filter their own data; `setSelection` updates all surfaces including editor markers.
- External extensions can register/unregister data providers, list/watch them, and call `showResources` with one or many resources; normalization (including minimal `ContributedTimelineItem` inputs), deterministic provider choice, cancellation, error results, and UI sync match section 3.
- External DX is copy-paste friendly: `api.ts`/`extension.ts` re-export complete types, `docs/extension-api.md` has working consumer/provider skeletons and manifest guidance, and optional item fields/domain/ids reduce provider boilerplate.
- Zero GPX-specific code exists in this repository; tests prove the generic contract with a fake provider.
- All unit/integration tests pass, unit coverage covers new pure-module branches including `timelineApiCore` (guarded selection/setData, listener snapshots, provider lifecycle/metadata snapshots, full `showResources` state machine/cancellation/superseding, and disposal) and integration tests cover the real VS Code adapter/UI wiring (including host/editor superseding), `npm run test:vscode` output is clean (only documented expected `[provider:` log lines), lint/compile pass, all files (including README and docs/plan) < 600 lines, no new dependencies, version `0.7.0` synced, README/docs updated, CHANGELOG question asked and CHANGELOG untouched unless confirmed.
- This plan file has been continuously updated during implementation: section 8 progress rows are complete, deviations and verification results are recorded, and the header status is `Complete`.

## 8. Implementation progress log (maintained by the coordinator)

Status values: `pending` → `in_progress` → `complete` (or `blocked` with reason). Update this section after every sub-agent report and verification run.

| Work package | Sub-agent | Status | Started | Completed | Changed files / tests / notes |
| --- | --- | --- | --- | --- | --- |
| WP0 — Contracts, source kind, labels | `contracts` | complete | 2026-12-28 | 2026-12-28 | files: timelineTypes.ts 40, protocol.ts 367, sourceLabel.ts 32 (new), apiTypes.ts 82 (new), dataValidation.ts 181, statusText.ts 37, webview/main.ts 547, protocol.test.ts 397, providerData.test.ts 488 (new); compile+lint+test pass (307 passing) incl. coordinator gate; no defects |
| WP1 — Pure data-provider registry | `registry` | complete | 2026-12-28 | 2026-12-28 | files: dataProviderRegistry.ts 522 (new), dataProviderRegistry.test.ts 585 (new); compile+lint+test pass (337 passing) incl. coordinator gate; no runtime vscode import; no defects |
| WP2 — Public API and activation wiring | `api` | complete | 2026-12-28 | 2026-12-28 | files: timelineApiCore.ts 588 (new), api.ts 63, extension.ts 247, timelineController.ts 226, timelineApiCore.test.ts 537, timelineApiCoreLifecycle.test.ts 354, timelineApiCoreShowResources.test.ts 594, timelineApiCoreCancellation.test.ts 584, timelineControllerProvider.test.ts 164; compile+lint+test pass (402 passing) incl. coordinator gate; no runtime vscode import in core; no defects |
| WP3 — Integration tests | `integration-tests` | complete | 2026-12-28 | 2026-12-28 | files: extensionApi.test.ts 462 (new), dataProviders.test.ts 573 (new), dataProviderErrors.test.ts 489 (new), dataProviderCancellation.test.ts 363 (new); integrationHelpers.ts and timeline.test.ts unchanged; compile+lint+unit(402)+test:vscode(42 passing) pass; captured log clean (no extension errors/warnings; OutputChannel `[provider:` lines documented per negative test); no source defects |
| WP4 — Documentation and version metadata | `docs-version` | complete | 2026-12-28 | 2026-12-28 | files: README.md 366, docs/extension-api.md 409 (new), package.json version 0.7.0, package-lock.json root+packages[""] 0.7.0; compile+lint+test pass (402 incl. version-sync); CHANGELOG untouched |
| WP5 — Integration and final verification | coordinator | complete | 2026-12-28 | 2026-12-28 | reviewed diffs (owned files only, timeline.test.ts unchanged, no GPX in src, no deps, no any/@ts-ignore, docs GPX activation snippet fixed); added 3 coverage tests (timelineApiCoreEdges.test.ts 120, lifecycle reveal, registry throwing-id); serial verification: compile+lint pass, clean:test+test 405 passing, coverage 98.15% stmts (timelineApiCore 94.89/90.65 branch, dataProviderRegistry 95.97/94.94), test:vscode 42 passing with clean captured log; all files <600; version 0.7.0 synced; CHANGELOG 0.7.0 entry added after user confirmation |

### Deviations & decisions

- (2026-12-28 pre-implementation review against codebase): `setSelection` must pre-clamp with `clampRangeToDomain` and ignore `null` results because `TimelineController.setRange` clears on no overlap (superseded by the edge-case corrections bullet: validate before clamp); empty data uses derived `{0,1}` domain; only exact `null` clears (undefined/invalid ranges ignored).
- (2026-12-28): `normalizeTimelineData` widens input to `unknown`, includes valid trimmed provider metadata only when resulting `sourceKind === 'provider'`, and does not synthesize `domain`; provider loads preserve valid contributed domain or omit it for `getDataDomain` derivation; contributed `sourceKind`/`provider` are ignored.
- (2026-12-28 DX): `ContributedTimelineItem` added with optional `id`/`label`/`lane` (minimal provider items require only `start`/`end`); shared `src/shared/sourceLabel.ts` guarantees host/webview label parity; `WebviewTestState.sourceLabel?` test hook added; `docs/extension-api.md` will hold complete copy-paste types/skeletons and activation caveats.
- (2026-12-28): Registry owns `[provider:<id>] ...` log prefix for `canHandle` failures; API context log owns prefix for provider logs; logging is best-effort; exact error message formats chosen in 3.4-3.5; malformed/empty `showResources` input does not cancel an active call while valid requests supersede before lookup.
- (2026-12-28): New unit test files (`providerData.test.ts`, `timelineControllerProvider.test.ts`) keep near-limit existing files under 600; Phase 3 build/test commands are serialized due shared `out/`; c8 unit coverage covers pure modules while runtime-`vscode` API branches are integration-covered. (API-handle disposal coverage updated by the plan-review bullet below: it is now unit-tested via the pure core.)
- (2026-12-28 plan hardening): `showResources` step 1 probes each resource's `toString()` once in try/catch (throwing/non-string is malformed input, no cancellation) and reads `options` defensively (non-string `providerId` treated as omitted); cancellation tracks per-call flag/id/CTS in a set, checks between `canHandle` candidates (optional `isCancelled` arg on `DataProviderRegistry.findProvider`), ignores late `canHandle` rejections when canceled, and API disposal cancels all in-flight calls. Post-disposal: mutators are no-ops, `onDidChange*` are inert, `registerDataProvider` throws `Error('Timeline API has been disposed.')`. Provider metadata requires a complete valid `{id, displayName}` pair (no partial merge); registry listener exceptions are caught/logged per listener; `buildData` guards getter throws. `extension.ts` logger uses a disposed flag plus try/catch rather than relying on subscription disposal order.
- (2026-12-28 plan review — testability architecture): extract all `TimelineApi`/provider/`showResources`/disposal logic into pure `src/services/timelineApiCore.ts` with injected `CancellationSource` factory, `reveal`, and logger; `src/services/api.ts` becomes a thin runtime-`vscode` adapter. The frozen public contract is unchanged. This enables plain-Mocha unit coverage for selection events, provider wiring, the full `showResources` state machine, concurrency/superseding, and API-handle disposal (previously code-review-only), keeps `api.ts` small, and adds `timelineApiCore.test.ts` + `timelineApiCoreShowResources.test.ts`. Cancellation predicate checks the per-call canceled flag/request id first and short-circuits before reading `token.isCancellationRequested` so disposed tokens are never read. WP3 may split new integration tests into additional owned files to respect the 600-line limit.
- (2026-12-28 plan review — contract hardening): `onDidChangeData`/`onDidChangeSelection` fan-out gains per-listener exception isolation (`Timeline API listener failed: <detail>`); `api.setData` supersedes in-flight `showResources` calls (single shared surface, last-writer-wins across extensions, documented); `setSelection` returns boolean (true accepted — applied/already-equal/exact `null`; false ignored); returned objects documented as read-only internal references; consumer pattern corrected to subscribe-then-read; `<detail>` defined once in 3.4; unknown-provider message quoting unified; WP2 may add `timelineApiCore*.test.ts` files to stay under 600 lines; WP4's package.json/package-lock edits gated behind WP3's verification runs; coordinator phase gates added; `followEditorSelection`/provider coexistence pinned as intended in 3.6; plan line-budget guidance added.
- (2026-12-28 plan review — edge-case corrections): `setSelection` snapshots/validates `isTimeRange` in try/catch before `clampRangeToDomain` (reversed/throwing input rejected), returns `false` after disposal; post-disposal `showResources` validates input first (empty `unhandled`/malformed `error`/valid non-empty `cancelled`) and `reveal()` resolves without invoking injected reveal; `setData` guards reads/normalization (malformed/throwing input no-op, no supersede) before superseding; host/editor-origin controller data changes also supersede not-yet-applied `showResources` calls; each `canHandle`/`provideData` gets a fresh resource array copy and step-1 `toString()` strings are cached and passed as optional `buildData(..., resourceStrings?)`; post-await cancellation is checked before normalization/logging; applied calls are non-cancellable and await reveal, returning `shown` even if superseded/disposed during reveal; unexpected exceptions return `{status:'error',message:<detail>}` (logged with provider/global template), `context.log` coercion failure logs `[provider:<id>] [unprintable log message]`; registry uses deterministic validation messages, retains trimmed metadata snapshots across unregister (by provider identity) for `buildData`, returns inert `onDidChange` and `undefined` `get` after dispose; API listener fan-out uses snapshot iteration; WP1–WP5 tests/docs updated accordingly.
- (2026-12-28 WP5): coordinator added coverage tests directly (`timelineApiCoreEdges.test.ts` 120 for superseding during contributed normalization, lifecycle reveal-delegation test, registry direct-call throwing-id test) and fixed `docs/extension-api.md` GPX quick-start (register provider once on activation, not inside the command); no production behavior changed after WP2; WP3/WP4 completed with split integration/docs files under 600.

### Verification log

- [x] `npm run compile` — pass (0.7.0, host+webview)
- [x] `npm run lint` — pass (0 errors)
- [x] Phase gate after each work package (coordinator-run serial `npm run compile` + `npm run test`): WP0 pass (307), WP1 pass (337), WP2 pass (402); WP3/WP4 covered by WP5 serial runs
- [x] `npm run clean:test` — pass (405 passing)
- [x] `npm run test` — pass (405 passing)
- [x] `npm run test:coverage` — 405 passing; pure-module coverage: timelineApiCore 94.89% stmts/90.65% branch, dataProviderRegistry 95.97%/94.94%, sourceLabel+dataValidation+statusText+protocol+timelineController 100%; thin vscode adapters covered by integration/code review
- [x] `npm run test:vscode` — 42 passing, exit 0; captured log `/tmp/wp5-vscode-test.log` inspected: no extension errors/warnings/stack traces (only unrelated VS Code AgentHost/MCP/url.parse noise); OutputChannel `[provider:` lines are not forwarded by vscode-test and are documented per WP3 negative test
- [x] `wc -l` on all changed files, `README.md`, `docs/extension-api.md`, and this plan (< 600 lines): max 594 (timelineApiCoreShowResources.test.ts), registry test 589, core 588, README 366, docs 408, plan 547
- [x] Version `0.7.0` synchronized in `package.json` and `package-lock.json`; README/docs accurate; no GPX code in `src/` (tests/docs only); no production deps; `timeline.test.ts` unchanged; no `any`/`@ts-ignore`; CHANGELOG 0.7.0 entry added after explicit user confirmation

### Changelog decision

- User asked about updating `CHANGELOG.md`: yes — confirmed on 2026-12-28 via question prompt after version bump to 0.7.0
- `CHANGELOG.md` edited: yes — added concise non-technical 0.7.0 entry (first commit fallback used; no version tags exist)
