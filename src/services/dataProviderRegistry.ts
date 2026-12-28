import type * as vscode from 'vscode';
import type { TimelineDataProvider } from './apiTypes.js';
import type { TimeRange, TimelineData, TimelineDataProviderInfo } from '../shared/timelineTypes.js';
import { normalizeTimelineData } from './dataValidation.js';

export type ProviderLog = (message: string) => void;

export interface DataProviderRegistryOptions {
    log?: ProviderLog;
}

interface ProviderEntry {
    readonly provider: TimelineDataProvider;
    readonly metadata: TimelineDataProviderInfo;
}

interface SanitizedContributed {
    readonly id: string | null;
    readonly title: string | null;
    readonly sourceUri: string | null;
    readonly domain: TimeRange | undefined;
    readonly items: unknown[];
}

type ProviderListener = (providers: readonly TimelineDataProviderInfo[]) => void;

function noopLog(_message: string): void {
    return;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    try {
        return !Array.isArray(value);
    } catch {
        return false;
    }
}

function nonEmptyString(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
        return null;
    }

    return trimmed;
}

function formatErrorDetail(error: unknown): string {
    try {
        if (error instanceof Error) {
            return error.message;
        }

        return String(error);
    } catch {
        return 'Unknown error';
    }
}

function readProperty(target: unknown, key: string): { ok: boolean; value: unknown } {
    if (!isRecord(target)) {
        return { ok: false, value: undefined };
    }

    try {
        return { ok: true, value: target[key] };
    } catch {
        return { ok: false, value: undefined };
    }
}

function resolveLog(options: unknown): ProviderLog {
    const field = readProperty(options, 'log');
    if (!field.ok || typeof field.value !== 'function') {
        return noopLog;
    }

    return field.value as ProviderLog;
}

function createNoopDisposable(): vscode.Disposable {
    return {
        dispose: () => {
            return;
        }
    };
}

function deriveProviderInfo(provider: unknown): TimelineDataProviderInfo | null {
    const idField = readProperty(provider, 'id');
    const displayNameField = readProperty(provider, 'displayName');
    if (!idField.ok || !displayNameField.ok) {
        return null;
    }

    const id = nonEmptyString(idField.value);
    const displayName = nonEmptyString(displayNameField.value);
    if (id === null || displayName === null) {
        return null;
    }

    return { id, displayName };
}

function providerIdForMessage(provider: unknown): string {
    const idField = readProperty(provider, 'id');
    if (!idField.ok) {
        return 'unknown';
    }

    const id = nonEmptyString(idField.value);
    if (id === null) {
        return 'unknown';
    }

    return id;
}

function readStringArray(values: readonly string[]): string[] | null {
    try {
        if (!Array.isArray(values)) {
            return null;
        }

        const result: string[] = [];
        for (let index = 0; index < values.length; index += 1) {
            const value: unknown = values[index];
            if (typeof value !== 'string') {
                return null;
            }

            result.push(value);
        }

        return result;
    } catch {
        return null;
    }
}

function probeResourceString(resource: unknown): string | null {
    const toStringField = readProperty(resource, 'toString');
    if (!toStringField.ok || typeof toStringField.value !== 'function') {
        return null;
    }

    try {
        const value: unknown = (toStringField.value as () => unknown).call(resource);
        if (typeof value !== 'string') {
            return null;
        }

        return value;
    } catch {
        return null;
    }
}

function resolveResourceStrings(
    resources: readonly vscode.Uri[],
    resourceStrings?: readonly string[]
): string[] {
    if (resourceStrings !== undefined) {
        const supplied = readStringArray(resourceStrings);
        if (supplied !== null && Array.isArray(resources) && supplied.length === resources.length) {
            return supplied;
        }
    }

    if (!Array.isArray(resources)) {
        throw new Error('Timeline data resources must be an array.');
    }

    const resolved: string[] = [];
    for (let index = 0; index < resources.length; index += 1) {
        const resource: unknown = resources[index];
        const text = probeResourceString(resource);
        if (text === null) {
            throw new Error('Timeline data resource cannot be converted to a string.');
        }

        resolved.push(text);
    }

    return resolved;
}

function resolveContributedDomain(value: unknown): TimeRange | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const startField = readProperty(value, 'start');
    const endField = readProperty(value, 'end');
    if (!startField.ok || !endField.ok) {
        throw new Error('Contributed domain could not be read.');
    }

    const start = startField.value;
    const end = endField.value;
    if (
        typeof start !== 'number' ||
        !Number.isFinite(start) ||
        typeof end !== 'number' ||
        !Number.isFinite(end) ||
        start >= end
    ) {
        return undefined;
    }

    return { start, end };
}

function extractContributed(contributed: unknown): SanitizedContributed {
    if (!isRecord(contributed)) {
        throw new Error('Contributed data must be an object.');
    }

    const itemsField = readProperty(contributed, 'items');
    if (!itemsField.ok || !Array.isArray(itemsField.value)) {
        throw new Error('Contributed data requires an items array.');
    }

    let itemsCopy: unknown[];
    try {
        itemsCopy = itemsField.value.slice();
    } catch {
        throw new Error('Contributed items could not be copied.');
    }

    const idField = readProperty(contributed, 'id');
    const titleField = readProperty(contributed, 'title');
    const sourceUriField = readProperty(contributed, 'sourceUri');
    const domainField = readProperty(contributed, 'domain');
    if (!idField.ok || !titleField.ok || !sourceUriField.ok || !domainField.ok) {
        throw new Error('Contributed data could not be read.');
    }

    return {
        id: nonEmptyString(idField.value),
        title: nonEmptyString(titleField.value),
        sourceUri: nonEmptyString(sourceUriField.value),
        domain: resolveContributedDomain(domainField.value),
        items: itemsCopy
    };
}

function isCancellationRequested(isCancelled?: () => boolean): boolean {
    if (typeof isCancelled !== 'function') {
        return false;
    }

    try {
        return Boolean(isCancelled());
    } catch {
        return false;
    }
}

export class DataProviderRegistry {
    private disposed = false;
    private entries: ProviderEntry[] = [];
    private readonly metadata = new Map<TimelineDataProvider, TimelineDataProviderInfo>();
    private readonly listeners = new Set<ProviderListener>();
    private readonly log: ProviderLog;

    constructor(options?: DataProviderRegistryOptions) {
        this.log = resolveLog(options);
    }

    register(provider: TimelineDataProvider): vscode.Disposable {
        if (this.disposed) {
            throw new Error('Timeline data provider registry has been disposed.');
        }

        if (!isRecord(provider)) {
            throw new Error('Timeline data provider must be an object.');
        }

        const idField = readProperty(provider, 'id');
        const id = idField.ok ? nonEmptyString(idField.value) : null;
        if (id === null) {
            throw new Error('Timeline data provider requires a non-empty id.');
        }

        const displayNameField = readProperty(provider, 'displayName');
        const displayName = displayNameField.ok ? nonEmptyString(displayNameField.value) : null;
        if (displayName === null) {
            throw new Error('Timeline data provider requires a non-empty displayName.');
        }

        const canHandleField = readProperty(provider, 'canHandle');
        if (!canHandleField.ok || typeof canHandleField.value !== 'function') {
            throw new Error('Timeline data provider requires a canHandle function.');
        }

        const provideDataField = readProperty(provider, 'provideData');
        if (!provideDataField.ok || typeof provideDataField.value !== 'function') {
            throw new Error('Timeline data provider requires a provideData function.');
        }

        if (this.entries.some((entry) => entry.metadata.id === id)) {
            throw new Error(`Timeline data provider "${id}" is already registered.`);
        }

        const metadata: TimelineDataProviderInfo = { id, displayName };
        const entry: ProviderEntry = { provider, metadata };
        this.entries.push(entry);
        this.metadata.set(provider, metadata);
        this.emitChange();

        let removed = false;
        return {
            dispose: () => {
                if (this.disposed || removed) {
                    return;
                }

                removed = true;
                const index = this.entries.indexOf(entry);
                if (index === -1) {
                    return;
                }

                this.entries.splice(index, 1);
                this.emitChange();
            }
        };
    }

    get(providerId: string): TimelineDataProvider | undefined {
        const entry = this.entries.find((item) => item.metadata.id === providerId);
        return entry?.provider;
    }

    list(): readonly TimelineDataProviderInfo[] {
        return this.entries.map((entry) => ({
            id: entry.metadata.id,
            displayName: entry.metadata.displayName
        }));
    }

    onDidChange(listener: (providers: readonly TimelineDataProviderInfo[]) => void): vscode.Disposable {
        if (this.disposed) {
            return createNoopDisposable();
        }

        this.listeners.add(listener);
        return {
            dispose: () => {
                if (this.disposed) {
                    return;
                }

                this.listeners.delete(listener);
            }
        };
    }

    async findProvider(
        resources: readonly vscode.Uri[],
        isCancelled?: () => boolean
    ): Promise<TimelineDataProvider | null> {
        if (this.disposed) {
            return null;
        }

        const snapshot = this.entries.slice();
        for (const entry of snapshot) {
            if (this.disposed || isCancellationRequested(isCancelled)) {
                return null;
            }

            let handled: unknown;
            try {
                handled = await entry.provider.canHandle([...resources]);
            } catch (error) {
                if (this.disposed || isCancellationRequested(isCancelled)) {
                    return null;
                }

                this.safeLog(
                    `[provider:${entry.metadata.id}] canHandle failed: ${formatErrorDetail(error)}`
                );
                continue;
            }

            if (this.disposed || isCancellationRequested(isCancelled)) {
                return null;
            }

            if (handled) {
                return entry.provider;
            }
        }

        return null;
    }

    buildData(
        provider: TimelineDataProvider,
        resources: readonly vscode.Uri[],
        contributed: unknown,
        resourceStrings?: readonly string[]
    ): TimelineData {
        const providerInfo = this.resolveProviderInfo(provider);
        const createInvalidError = (): Error => {
            return new Error(`Provider "${providerInfo.id}" returned invalid timeline data.`);
        };

        let extracted: SanitizedContributed;
        let resolvedStrings: string[];
        try {
            extracted = extractContributed(contributed);
            resolvedStrings = resolveResourceStrings(resources, resourceStrings);
        } catch {
            throw createInvalidError();
        }

        const defaultSourceUri = resolvedStrings.length === 1 ? resolvedStrings[0] : undefined;
        const title = extracted.title ?? providerInfo.displayName;
        const id = extracted.id ?? `provider:${providerInfo.id}:${resolvedStrings.join(',')}`;
        const sourceUri = extracted.sourceUri ?? defaultSourceUri;

        const candidate: Record<string, unknown> = {
            id,
            title,
            items: extracted.items,
            sourceKind: 'provider',
            provider: providerInfo
        };
        if (sourceUri !== undefined) {
            candidate.sourceUri = sourceUri;
        }
        if (extracted.domain !== undefined) {
            candidate.domain = extracted.domain;
        }

        const defaults: {
            sourceKind: 'provider';
            title: string;
            sourceUri?: string;
            provider: TimelineDataProviderInfo;
        } = {
            sourceKind: 'provider',
            title: providerInfo.displayName,
            provider: providerInfo
        };
        if (defaultSourceUri !== undefined) {
            defaults.sourceUri = defaultSourceUri;
        }

        let normalized: TimelineData;
        try {
            normalized = normalizeTimelineData(candidate, defaults);
        } catch {
            throw createInvalidError();
        }

        if (normalized.items.length === 0) {
            throw new Error(`Provider "${providerInfo.id}" returned no valid timeline items.`);
        }

        return normalized;
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }

        this.disposed = true;
        this.entries = [];
        this.metadata.clear();
        this.listeners.clear();
    }

    private resolveProviderInfo(provider: TimelineDataProvider): TimelineDataProviderInfo {
        const stored = this.metadata.get(provider);
        if (stored !== undefined) {
            return stored;
        }

        const derived = deriveProviderInfo(provider);
        if (derived !== null) {
            return derived;
        }

        throw new Error(`Provider "${providerIdForMessage(provider)}" returned invalid timeline data.`);
    }

    private emitChange(): void {
        const listenerSnapshot = Array.from(this.listeners);
        for (const listener of listenerSnapshot) {
            if (this.disposed) {
                return;
            }

            try {
                listener(this.list());
            } catch (error) {
                this.safeLog(`Timeline data provider listener failed: ${formatErrorDetail(error)}`);
            }
        }
    }

    private safeLog(message: string): void {
        try {
            this.log(message);
        } catch {
            return;
        }
    }
}
