import type { TimeRange, TimelineData, TimelineItem, TimelineSnapshot } from '../shared/timelineTypes.js';
import type { RangeChangeSource } from '../shared/protocol.js';
import {
    clampRangeToDomain,
    clampViewport,
    getDataDomain,
    itemsInRange,
    rangesEqual
} from '../shared/rangeMath.js';

export type ChangeOrigin = 'host' | 'webview' | 'api' | 'editor' | 'provider';
export type ChangeReason = 'data' | 'range' | 'viewport' | 'notice';

export interface TimelineChangeEvent {
    snapshot: TimelineSnapshot;
    reason: ChangeReason;
    origin: ChangeOrigin;
    source: RangeChangeSource;
    dataChanged: boolean;
    rangeChanged: boolean;
}

export interface TimelineControllerOptions {
    initialData: TimelineData;
    initialRange?: TimeRange | null;
    initialNotice?: string | null;
}

export interface SetRangeOptions {
    origin?: ChangeOrigin;
    source?: RangeChangeSource;
}

export interface SetViewportOptions {
    origin?: ChangeOrigin;
}

export interface SetNoticeOptions {
    origin?: ChangeOrigin;
}

export interface SetDataOptions {
    origin?: ChangeOrigin;
    notice?: string | null;
    preserveRange?: boolean;
}

export type TimelineListener = (event: TimelineChangeEvent) => void;

function copyRange(range: TimeRange | null): TimeRange | null {
    if (range === null) {
        return null;
    }

    return { ...range };
}

function copySnapshot(snapshot: TimelineSnapshot): TimelineSnapshot {
    return {
        data: snapshot.data,
        range: copyRange(snapshot.range),
        viewport: copyRange(snapshot.viewport),
        notice: snapshot.notice
    };
}

function defaultRangeSource(range: TimeRange | null, origin: ChangeOrigin): RangeChangeSource {
    if (range === null) {
        return 'clear';
    }

    if (origin === 'api') {
        return 'api';
    }

    if (origin === 'editor') {
        return 'editor';
    }

    if (origin === 'provider') {
        return 'provider';
    }

    return 'host';
}

export class TimelineController {
    private data: TimelineData;
    private range: TimeRange | null;
    private viewport: TimeRange | null;
    private notice: string | null;
    private readonly listeners = new Set<TimelineListener>();

    constructor(options: TimelineControllerOptions) {
        const domain = getDataDomain(options.initialData);
        this.data = options.initialData;
        this.range = options.initialRange ? clampRangeToDomain(options.initialRange, domain) : null;
        this.viewport = null;
        this.notice = options.initialNotice ?? null;
    }

    getSnapshot(): TimelineSnapshot {
        return {
            data: this.data,
            range: copyRange(this.range),
            viewport: copyRange(this.viewport),
            notice: this.notice
        };
    }

    getData(): TimelineData {
        return this.data;
    }

    getRange(): TimeRange | null {
        return copyRange(this.range);
    }

    getViewport(): TimeRange | null {
        return copyRange(this.viewport);
    }

    getNotice(): string | null {
        return this.notice;
    }

    getDomain(): TimeRange {
        return getDataDomain(this.data);
    }

    getSelectedItems(): TimelineItem[] {
        if (this.range === null) {
            return [];
        }

        return itemsInRange(this.data.items, this.range);
    }

    setData(data: TimelineData, options?: SetDataOptions): void {
        const previousRange = this.range;
        const domain = getDataDomain(data);
        this.data = data;
        this.range = options?.preserveRange && previousRange !== null
            ? clampRangeToDomain(previousRange, domain)
            : null;
        this.viewport = null;
        this.notice = options?.notice ?? null;
        const origin = options?.origin ?? 'host';
        let source: RangeChangeSource = 'host';
        if (origin === 'api') {
            source = 'api';
        } else if (origin === 'editor') {
            source = 'editor';
        } else if (origin === 'provider') {
            source = 'provider';
        }
        this.emitChange('data', origin, source, true, !rangesEqual(previousRange, this.range));
    }

    setRange(range: TimeRange | null, options?: SetRangeOptions): void {
        const nextRange = range === null ? null : clampRangeToDomain(range, this.getDomain());
        const origin = options?.origin ?? 'host';
        const source = options?.source ?? defaultRangeSource(nextRange, origin);
        if (rangesEqual(this.range, nextRange)) {
            return;
        }

        this.range = nextRange;
        this.emitChange('range', origin, source, false, true);
    }

    setViewport(viewport: TimeRange | null, options?: SetViewportOptions): void {
        const nextViewport = viewport === null ? null : clampViewport(viewport, this.getDomain());
        const origin = options?.origin ?? 'host';
        if (rangesEqual(this.viewport, nextViewport)) {
            return;
        }

        this.viewport = nextViewport;
        this.emitChange('viewport', origin, 'host', false, false);
    }

    setNotice(notice: string | null, options?: SetNoticeOptions): void {
        if (this.notice === notice) {
            return;
        }

        this.notice = notice;
        const origin = options?.origin ?? 'host';
        this.emitChange('notice', origin, 'host', false, false);
    }

    clearRange(options?: SetRangeOptions): void {
        this.setRange(null, {
            origin: options?.origin ?? 'host',
            source: options?.source ?? 'clear'
        });
    }

    subscribe(listener: TimelineListener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    private emitChange(
        reason: ChangeReason,
        origin: ChangeOrigin,
        source: RangeChangeSource,
        dataChanged: boolean,
        rangeChanged: boolean
    ): void {
        const snapshot = this.getSnapshot();
        for (const listener of Array.from(this.listeners)) {
            listener({
                snapshot: copySnapshot(snapshot),
                reason,
                origin,
                source,
                dataChanged,
                rangeChanged
            });
        }
    }
}
