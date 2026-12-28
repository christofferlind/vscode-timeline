import type * as vscode from 'vscode';
import type {
    ShowResourcesOptions,
    ShowResourcesResult,
    TimelineApi,
    TimelineDataProvider,
    TimelineSelectionEvent
} from './apiTypes.js';
import type {
    TimeRange,
    TimelineData,
    TimelineDataProviderInfo,
    TimelineItem
} from '../shared/timelineTypes.js';
import type { TimelineController } from '../timeline/timelineController.js';
import { isTimeRange } from '../shared/protocol.js';
import { clampRangeToDomain } from '../shared/rangeMath.js';
import { normalizeTimelineData } from './dataValidation.js';
import { DataProviderRegistry } from './dataProviderRegistry.js';

export interface CancellationSource {
    readonly token: vscode.CancellationToken;
    cancel(): void;
    dispose(): void;
}

export interface CreateTimelineApiCoreOptions {
    controller: TimelineController;
    createCancellationSource: () => CancellationSource;
    reveal: () => Thenable<void>;
    log?: (message: string) => void;
}

export interface TimelineApiHandle {
    api: TimelineApi;
    dispose(): void;
}

type DataListener = (data: TimelineData) => void;
type SelectionListener = (selection: TimelineSelectionEvent) => void;
type ProviderListener = (providers: readonly TimelineDataProviderInfo[]) => void;

interface InFlightCall {
    readonly requestId: number;
    readonly source: CancellationSource;
    canceled: boolean;
    applied: boolean;
    sourceDisposed: boolean;
}

interface ShowResourcesInput {
    readonly resources: readonly vscode.Uri[];
    readonly resourceStrings: readonly string[];
    readonly providerId: string | undefined;
    readonly reveal: boolean;
}

interface ProviderSnapshotEntry {
    readonly provider: TimelineDataProvider;
    readonly info: TimelineDataProviderInfo;
}

type ResolvedShowResourcesOptions = Pick<ShowResourcesInput, 'providerId' | 'reveal'>;

type ShowResourcesValidation =
    | { readonly status: 'invalid' }
    | { readonly status: 'empty' }
    | { readonly status: 'valid'; readonly input: ShowResourcesInput };

const INVALID_RESOURCES_MESSAGE = 'Invalid resources passed to showResources.';

function noop(): void {
    return;
}

function createInertDisposable(): vscode.Disposable {
    return { dispose: noop };
}

function resolveLogger(options: unknown): (message: string) => void {
    let log: unknown;
    try {
        if (typeof options !== 'object' || options === null) {
            return noop;
        }
        log = (options as { log?: unknown }).log;
    } catch {
        return noop;
    }
    if (typeof log !== 'function') {
        return noop;
    }
    const writer = log as (message: string) => void;
    return (message: string): void => {
        try {
            writer(message);
        } catch {
            return;
        }
    };
}

function formatErrorDetail(error: unknown): string {
    try {
        return error instanceof Error ? error.message : String(error);
    } catch {
        return 'Unknown error';
    }
}

function normalizeApiData(input: unknown): TimelineData | null {
    try {
        if (typeof input !== 'object' || input === null || Array.isArray(input)) {
            return null;
        }
        return normalizeTimelineData(
            { ...(input as Record<string, unknown>), sourceKind: 'api' },
            { sourceKind: 'api', title: 'Timeline API' }
        );
    } catch {
        return null;
    }
}

function resolveResourceString(resource: unknown): string | null {
    if (typeof resource !== 'object' || resource === null) {
        return null;
    }
    try {
        if (Array.isArray(resource)) {
            return null;
        }
        const toStringValue = (resource as { toString?: unknown }).toString;
        if (typeof toStringValue !== 'function') {
            return null;
        }
        const value: unknown = (toStringValue as () => unknown).call(resource);
        return typeof value === 'string' ? value : null;
    } catch {
        return null;
    }
}

function resolveShowResourcesOptions(options: unknown): ResolvedShowResourcesOptions {
    const fallback: ResolvedShowResourcesOptions = { providerId: undefined, reveal: true };
    if (typeof options !== 'object' || options === null) {
        return fallback;
    }
    try {
        if (Array.isArray(options)) {
            return fallback;
        }
        const record = options as Record<string, unknown>;
        const providerIdValue = record.providerId;
        const revealValue = record.reveal;
        return {
            providerId: typeof providerIdValue === 'string' ? providerIdValue : undefined,
            reveal: revealValue !== false
        };
    } catch {
        return fallback;
    }
}

function validateShowResourcesInput(
    resources: unknown,
    options: unknown
): ShowResourcesValidation {
    let resolvedResources: vscode.Uri[];
    const resourceStrings: string[] = [];
    try {
        if (!Array.isArray(resources)) {
            return { status: 'invalid' };
        }
        const length = resources.length;
        resolvedResources = [];
        for (let index = 0; index < length; index += 1) {
            const resource: unknown = resources[index];
            const resolved = resolveResourceString(resource);
            if (resolved === null) {
                return { status: 'invalid' };
            }
            resolvedResources.push(resource as vscode.Uri);
            resourceStrings.push(resolved);
        }
    } catch {
        return { status: 'invalid' };
    }
    if (resolvedResources.length === 0) {
        return { status: 'empty' };
    }
    const resolvedOptions = resolveShowResourcesOptions(options);
    return {
        status: 'valid',
        input: {
            resources: resolvedResources,
            resourceStrings,
            providerId: resolvedOptions.providerId,
            reveal: resolvedOptions.reveal
        }
    };
}

function notifyListeners<T>(
    listeners: Set<(value: T) => void>,
    value: T,
    isDisposed: () => boolean,
    log: (message: string) => void
): void {
    for (const listener of Array.from(listeners)) {
        if (isDisposed()) {
            return;
        }
        try {
            listener(value);
        } catch (error) {
            log(`Timeline API listener failed: ${formatErrorDetail(error)}`);
        }
    }
}

export function createTimelineApiCore(options: CreateTimelineApiCoreOptions): TimelineApiHandle {
    const { controller } = options;
    const log = resolveLogger(options);
    const registry = new DataProviderRegistry({ log });
    const dataListeners = new Set<DataListener>();
    const selectionListeners = new Set<SelectionListener>();
    const inFlightCalls = new Set<InFlightCall>();
    let disposed = false;
    let activeRequestId = 0;
    let nextRequestId = 0;

    const cancelCall = (call: InFlightCall): void => {
        if (call.applied) {
            return;
        }
        call.canceled = true;
        try {
            call.source.cancel();
        } catch {
            return;
        }
    };

    const disposeCallSource = (call: InFlightCall): void => {
        if (call.sourceDisposed) {
            return;
        }
        call.sourceDisposed = true;
        try {
            call.source.dispose();
        } catch {
            return;
        }
    };

    const cancelPendingCalls = (): void => {
        for (const call of Array.from(inFlightCalls)) {
            cancelCall(call);
        }
    };

    const emit = <T>(listeners: Set<(value: T) => void>, value: T): void => {
        notifyListeners(listeners, value, () => disposed, log);
    };

    const addListener = <T>(
        listeners: Set<(value: T) => void>,
        listener: (value: T) => void
    ): vscode.Disposable => {
        if (disposed) {
            return createInertDisposable();
        }
        listeners.add(listener);
        return {
            dispose: () => {
                listeners.delete(listener);
            }
        };
    };

    const unsubscribeController = controller.subscribe((event) => {
        if (disposed) {
            return;
        }
        if (event.dataChanged && event.origin !== 'provider') {
            cancelPendingCalls();
        }
        if (event.dataChanged) {
            emit(dataListeners, event.snapshot.data);
        }
        if (event.dataChanged || event.rangeChanged) {
            emit(selectionListeners, {
                range: event.snapshot.range,
                items: controller.getSelectedItems(),
                source: event.source,
                dataId: event.snapshot.data.id,
                windowChanged: event.rangeChanged
            });
        }
    });

    const isCallCancelled = (call: InFlightCall): boolean => {
        if (call.canceled || call.requestId !== activeRequestId) {
            return true;
        }
        if (call.applied) {
            return false;
        }
        try {
            return call.source.token.isCancellationRequested;
        } catch {
            return true;
        }
    };

    const createCall = (): InFlightCall => {
        nextRequestId += 1;
        const call: InFlightCall = {
            requestId: nextRequestId,
            source: options.createCancellationSource(),
            canceled: false,
            applied: false,
            sourceDisposed: false
        };
        activeRequestId = call.requestId;
        inFlightCalls.add(call);
        return call;
    };

    const snapshotProviders = (): ProviderSnapshotEntry[] => {
        const snapshot: ProviderSnapshotEntry[] = [];
        for (const info of registry.list()) {
            const provider = registry.get(info.id);
            if (provider === undefined) {
                continue;
            }
            snapshot.push({ provider, info });
        }
        return snapshot;
    };

    const runShowResources = async (input: ShowResourcesInput): Promise<ShowResourcesResult> => {
        let call: InFlightCall | undefined;
        let selectedInfo: TimelineDataProviderInfo | undefined;
        try {
            cancelPendingCalls();
            const newCall = createCall();
            call = newCall;
            const entries = snapshotProviders();
            let selection: ProviderSnapshotEntry | undefined;
            if (input.providerId !== undefined) {
                selection = entries.find((entry) => entry.info.id === input.providerId);
                if (selection === undefined) {
                    return {
                        status: 'error',
                        message: `Unknown Timeline data provider "${input.providerId}"`
                    };
                }
            } else {
                const found = await registry.findProvider(
                    [...input.resources],
                    () => isCallCancelled(newCall)
                );
                if (isCallCancelled(newCall)) {
                    return { status: 'cancelled' };
                }
                if (found === null) {
                    return { status: 'unhandled' };
                }
                selection = entries.find((entry) => entry.provider === found);
                if (selection === undefined) {
                    return { status: 'unhandled' };
                }
            }
            const info = selection.info;
            const provider = selection.provider;
            const providerId = info.id;
            selectedInfo = info;
            if (isCallCancelled(newCall)) {
                return { status: 'cancelled' };
            }
            const context = {
                cancellationToken: newCall.source.token,
                log(message: string): void {
                    let text: string;
                    try {
                        const value: unknown = message;
                        text = typeof value === 'string' ? value : String(value);
                    } catch {
                        log(`[provider:${providerId}] [unprintable log message]`);
                        return;
                    }
                    log(`[provider:${providerId}] ${text}`);
                }
            };
            let contributed: unknown;
            try {
                contributed = await provider.provideData([...input.resources], context);
            } catch (error) {
                if (isCallCancelled(newCall)) {
                    return { status: 'cancelled' };
                }
                const detail = formatErrorDetail(error);
                log(`[provider:${providerId}] provideData failed: ${detail}`);
                return {
                    status: 'error',
                    message: `Timeline data provider "${providerId}" failed: ${detail}`
                };
            }
            if (isCallCancelled(newCall)) {
                return { status: 'cancelled' };
            }
            let data: TimelineData;
            try {
                data = registry.buildData(provider, input.resources, contributed, input.resourceStrings);
            } catch (error) {
                if (isCallCancelled(newCall)) {
                    return { status: 'cancelled' };
                }
                const message = formatErrorDetail(error);
                log(`[provider:${providerId}] ${message}`);
                return { status: 'error', message };
            }
            if (isCallCancelled(newCall)) {
                return { status: 'cancelled' };
            }
            newCall.applied = true;
            inFlightCalls.delete(newCall);
            controller.setData(data, { origin: 'provider', notice: null });
            if (input.reveal) {
                try {
                    await options.reveal();
                } catch (error) {
                    log(`[provider:${providerId}] reveal failed: ${formatErrorDetail(error)}`);
                }
            }
            return { status: 'shown', data };
        } catch (error) {
            if (call !== undefined && isCallCancelled(call)) {
                return { status: 'cancelled' };
            }
            const detail = formatErrorDetail(error);
            if (selectedInfo !== undefined) {
                log(`[provider:${selectedInfo.id}] ${detail}`);
            } else {
                log(`Timeline showResources failed: ${detail}`);
            }
            return { status: 'error', message: detail };
        } finally {
            if (call !== undefined) {
                inFlightCalls.delete(call);
                disposeCallSource(call);
            }
        }
    };

    const api: TimelineApi = {
        apiVersion: 1,
        setData(data: TimelineData): void {
            if (disposed) {
                return;
            }
            const normalized = normalizeApiData(data);
            if (normalized === null || disposed) {
                return;
            }
            cancelPendingCalls();
            if (disposed) {
                return;
            }
            controller.setData(normalized, { origin: 'api', notice: null });
        },
        getData(): TimelineData {
            return controller.getData();
        },
        getSelection(): TimeRange | null {
            return controller.getRange();
        },
        getSelectedItems(): TimelineItem[] {
            return controller.getSelectedItems();
        },
        setSelection(range: TimeRange | null): boolean {
            if (disposed) {
                return false;
            }
            if (range === null) {
                controller.clearRange({ origin: 'api', source: 'clear' });
                return true;
            }
            const candidate: unknown = range;
            let rawStart: unknown;
            let rawEnd: unknown;
            try {
                if (typeof candidate !== 'object' || candidate === null) {
                    return false;
                }
                const record = candidate as Record<string, unknown>;
                rawStart = record.start;
                rawEnd = record.end;
            } catch {
                return false;
            }
            const snapshot: unknown = { start: rawStart, end: rawEnd };
            if (!isTimeRange(snapshot) || disposed) {
                return false;
            }
            const clamped = clampRangeToDomain(snapshot, controller.getDomain());
            if (clamped === null) {
                return false;
            }
            controller.setRange(clamped, { origin: 'api', source: 'api' });
            return true;
        },
        clearSelection(): void {
            if (disposed) {
                return;
            }
            controller.clearRange({ origin: 'api', source: 'clear' });
        },
        onDidChangeData(listener: DataListener): vscode.Disposable {
            return addListener(dataListeners, listener);
        },
        onDidChangeSelection(listener: SelectionListener): vscode.Disposable {
            return addListener(selectionListeners, listener);
        },
        registerDataProvider(provider: TimelineDataProvider): vscode.Disposable {
            if (disposed) {
                throw new Error('Timeline API has been disposed.');
            }
            return registry.register(provider);
        },
        getDataProviders(): readonly TimelineDataProviderInfo[] {
            if (disposed) {
                return [];
            }
            return registry.list();
        },
        onDidChangeDataProviders(listener: ProviderListener): vscode.Disposable {
            if (disposed) {
                return createInertDisposable();
            }
            return registry.onDidChange(listener);
        },
        async showResources(
            resources: readonly vscode.Uri[],
            showOptions?: ShowResourcesOptions
        ): Promise<ShowResourcesResult> {
            const validation = validateShowResourcesInput(resources, showOptions);
            if (validation.status === 'invalid') {
                return { status: 'error', message: INVALID_RESOURCES_MESSAGE };
            }
            if (validation.status === 'empty') {
                return { status: 'unhandled' };
            }
            if (disposed) {
                return { status: 'cancelled' };
            }
            return runShowResources(validation.input);
        },
        reveal(): Thenable<void> {
            if (disposed) {
                return Promise.resolve();
            }
            return options.reveal();
        }
    };

    const dispose = (): void => {
        if (disposed) {
            return;
        }
        disposed = true;
        const pending = Array.from(inFlightCalls);
        inFlightCalls.clear();
        for (const call of pending) {
            cancelCall(call);
            disposeCallSource(call);
        }
        activeRequestId = 0;
        registry.dispose();
        unsubscribeController();
        dataListeners.clear();
        selectionListeners.clear();
    };

    return { api, dispose };
}
