import type { TimeRange, TimelineData, TimelineSnapshot } from './timelineTypes.js';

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

export interface HydrateMessage {
    type: 'hydrate';
    snapshot: TimelineSnapshot;
}

export interface SetDataMessage {
    type: 'setData';
    data: TimelineData;
    range: TimeRange | null;
    notice: string | null;
}

export interface SetRangeMessage {
    type: 'setRange';
    range: TimeRange | null;
}

export interface SetViewportMessage {
    type: 'setViewport';
    viewport: TimeRange | null;
}

export interface SetNoticeMessage {
    type: 'setNotice';
    notice: string | null;
}

export interface ZoomToSelectionMessage {
    type: 'zoomToSelection';
}

export interface ResetZoomMessage {
    type: 'resetZoom';
}

export interface ZoomInMessage {
    type: 'zoomIn';
}

export interface ZoomOutMessage {
    type: 'zoomOut';
}

export interface TestRequestStateMessage {
    type: 'testRequestState';
    requestId: string;
}

export interface TestPointerEvent {
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'dblclick' | 'wheel';
    x: number;
    y?: number;
    button?: number;
    deltaY?: number;
    shiftKey?: boolean;
    pointerId?: number;
}

export interface TestPointerMessage {
    type: 'testPointer';
    requestId: string;
    target: 'main' | 'overview';
    events: TestPointerEvent[];
}

export type HostToWebviewMessage =
    | HydrateMessage
    | SetDataMessage
    | SetRangeMessage
    | SetViewportMessage
    | SetNoticeMessage
    | ZoomToSelectionMessage
    | ResetZoomMessage
    | ZoomInMessage
    | ZoomOutMessage
    | TestRequestStateMessage
    | TestPointerMessage;

export interface ReadyMessage {
    type: 'ready';
}

export interface RangeChangedMessage {
    type: 'rangeChanged';
    range: TimeRange | null;
    source: RangeChangeSource;
}

export interface ViewportChangedMessage {
    type: 'viewportChanged';
    viewport: TimeRange;
}

export interface ItemActivatedMessage {
    type: 'itemActivated';
    id: string;
}

export interface WebviewLogMessage {
    type: 'webviewLog';
    level: 'error' | 'warn' | 'info';
    message: string;
}

export interface TestCanvasSize {
    width: number;
    height: number;
}

export interface WebviewContextState {
    webviewSection: string;
    timelineHasSelection: boolean;
    timelineZoomed: boolean;
}

export interface WebviewTestState {
    dataId: string;
    range: TimeRange | null;
    viewport: TimeRange;
    itemsInRange: string[];
    notice: string | null;
    sourceLabel?: string;
    context: WebviewContextState;
    canvasSizes: {
        main: TestCanvasSize;
        overview: TestCanvasSize;
    };
}

export interface TestStateMessage {
    type: 'testState';
    requestId: string;
    state: WebviewTestState;
}

export interface TestPointerResultMessage {
    type: 'testPointerResult';
    requestId: string;
    ok: boolean;
    error?: string;
}

export type WebviewToHostMessage =
    | ReadyMessage
    | RangeChangedMessage
    | ViewportChangedMessage
    | ItemActivatedMessage
    | WebviewLogMessage
    | TestStateMessage
    | TestPointerResultMessage;

const WEBVIEW_MESSAGE_TYPES = new Set([
    'ready',
    'rangeChanged',
    'viewportChanged',
    'itemActivated',
    'webviewLog',
    'testState',
    'testPointerResult'
]);

const TEST_POINTER_EVENT_TYPES = new Set([
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'dblclick',
    'wheel'
]);

const WEBVIEW_LOG_LEVELS = new Set(['error', 'warn', 'info']);

const RANGE_CHANGE_SOURCES = new Set([
    'draw',
    'slide',
    'resize',
    'clear',
    'keyboard',
    'host',
    'api',
    'editor',
    'provider'
]);

export function isRangeChangeSource(value: unknown): value is RangeChangeSource {
    return typeof value === 'string' && RANGE_CHANGE_SOURCES.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

export function isTestPointerEvent(value: unknown): value is TestPointerEvent {
    if (!isRecord(value) || typeof value.type !== 'string' || !TEST_POINTER_EVENT_TYPES.has(value.type)) {
        return false;
    }

    if (!isFiniteNumber(value.x)) {
        return false;
    }

    if (value.y !== undefined && !isFiniteNumber(value.y)) {
        return false;
    }
    if (value.button !== undefined && !isFiniteNumber(value.button)) {
        return false;
    }
    if (value.deltaY !== undefined && !isFiniteNumber(value.deltaY)) {
        return false;
    }
    if (value.shiftKey !== undefined && typeof value.shiftKey !== 'boolean') {
        return false;
    }
    if (value.pointerId !== undefined && !isFiniteNumber(value.pointerId)) {
        return false;
    }

    return true;
}

function isCanvasSize(value: unknown): value is TestCanvasSize {
    return isRecord(value) && isFiniteNumber(value.width) && isFiniteNumber(value.height);
}

function isWebviewContextState(value: unknown): value is WebviewContextState {
    return (
        isRecord(value) &&
        typeof value.webviewSection === 'string' &&
        typeof value.timelineHasSelection === 'boolean' &&
        typeof value.timelineZoomed === 'boolean'
    );
}

export function isTimeRange(value: unknown): value is TimeRange {
    if (!isRecord(value)) {
        return false;
    }

    return (
        isFiniteNumber(value.start) &&
        isFiniteNumber(value.end) &&
        value.start < value.end
    );
}

export function isWebviewToHostMessage(value: unknown): value is WebviewToHostMessage {
    if (!isRecord(value) || typeof value.type !== 'string') {
        return false;
    }

    if (!WEBVIEW_MESSAGE_TYPES.has(value.type)) {
        return false;
    }

    switch (value.type) {
        case 'ready':
            return true;
        case 'rangeChanged':
            return (
                (value.range === null || isTimeRange(value.range)) &&
                isRangeChangeSource(value.source)
            );
        case 'viewportChanged':
            return isTimeRange(value.viewport);
        case 'itemActivated':
            return typeof value.id === 'string';
        case 'webviewLog':
            return typeof value.message === 'string' && typeof value.level === 'string' && WEBVIEW_LOG_LEVELS.has(value.level);
        case 'testState': {
            if (typeof value.requestId !== 'string' || !isRecord(value.state)) {
                return false;
            }

            const state = value.state;
            if (!isRecord(state.canvasSizes)) {
                return false;
            }

            return (
                typeof state.dataId === 'string' &&
                (state.range === null || isTimeRange(state.range)) &&
                isTimeRange(state.viewport) &&
                Array.isArray(state.itemsInRange) &&
                state.itemsInRange.every((itemId) => typeof itemId === 'string') &&
                (state.notice === null || typeof state.notice === 'string') &&
                (state.sourceLabel === undefined || typeof state.sourceLabel === 'string') &&
                isWebviewContextState(state.context) &&
                isCanvasSize(state.canvasSizes.main) &&
                isCanvasSize(state.canvasSizes.overview)
            );
        }
        case 'testPointerResult':
            return (
                typeof value.requestId === 'string' &&
                typeof value.ok === 'boolean' &&
                (value.error === undefined || typeof value.error === 'string')
            );
        default:
            return false;
    }
}

export function isHostToWebviewMessage(value: unknown): value is HostToWebviewMessage {
    if (!isRecord(value) || typeof value.type !== 'string') {
        return false;
    }

    switch (value.type) {
        case 'hydrate': {
            if (!isRecord(value.snapshot)) {
                return false;
            }

            return (
                isRecord(value.snapshot.data) &&
                (value.snapshot.range === null || isTimeRange(value.snapshot.range)) &&
                (value.snapshot.viewport === null || isTimeRange(value.snapshot.viewport)) &&
                (value.snapshot.notice === null || typeof value.snapshot.notice === 'string')
            );
        }
        case 'setData':
            return (
                isRecord(value.data) &&
                (value.range === null || isTimeRange(value.range)) &&
                (value.notice === null || typeof value.notice === 'string')
            );
        case 'setRange':
            return value.range === null || isTimeRange(value.range);
        case 'setViewport':
            return value.viewport === null || isTimeRange(value.viewport);
        case 'setNotice':
            return value.notice === null || typeof value.notice === 'string';
        case 'zoomToSelection':
        case 'resetZoom':
        case 'zoomIn':
        case 'zoomOut':
            return true;
        case 'testRequestState':
            return typeof value.requestId === 'string';
        case 'testPointer':
            return (
                typeof value.requestId === 'string' &&
                (value.target === 'main' || value.target === 'overview') &&
                Array.isArray(value.events) &&
                value.events.every((event) => isTestPointerEvent(event))
            );
        default:
            return false;
    }
}
