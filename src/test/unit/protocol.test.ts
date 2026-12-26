import * as assert from 'assert';
import type { TimelineData, TimelineSnapshot } from '../../shared/timelineTypes.js';
import type { TestPointerEvent, WebviewTestState } from '../../shared/protocol.js';
import {
    isHostToWebviewMessage,
    isRangeChangeSource,
    isTestPointerEvent,
    isTimeRange,
    isWebviewToHostMessage
} from '../../shared/protocol.js';

const sampleData: TimelineData = {
    id: 'data-1',
    title: 'Data',
    sourceKind: 'sample',
    items: [
        {
            id: 'item-1',
            label: 'Item',
            lane: 'Lane',
            start: 1,
            end: 2
        }
    ],
    domain: { start: 0, end: 3 }
};

const sampleSnapshot: TimelineSnapshot = {
    data: sampleData,
    range: { start: 1, end: 2 },
    viewport: { start: 0, end: 3 },
    notice: null
};

const sampleState: WebviewTestState = {
    dataId: 'data-1',
    range: null,
    viewport: { start: 0, end: 3 },
    itemsInRange: ['item-1'],
    notice: null,
    canvasSizes: {
        main: { width: 800, height: 300 },
        overview: { width: 800, height: 64 }
    }
};

const samplePointerEvents: TestPointerEvent[] = [
    { type: 'pointerdown', x: 0 },
    { type: 'pointermove', x: 10.5, y: 20.5, button: 0, pointerId: 2 },
    { type: 'pointerup', x: 0, y: 0, button: 2, shiftKey: true, pointerId: 3 },
    { type: 'pointercancel', x: -1, y: -2, shiftKey: false },
    { type: 'dblclick', x: 100, y: 200, button: 1 },
    { type: 'wheel', x: 50, y: 60, deltaY: -120, shiftKey: true }
];

suite('protocol isTimeRange', () => {
    test('accepts finite ordered ranges', () => {
        assert.strictEqual(isTimeRange({ start: 0, end: 1 }), true);
        assert.strictEqual(isTimeRange({ start: -5, end: -1 }), true);
        assert.strictEqual(isTimeRange({ start: -1.5, end: 2.5 }), true);
        assert.strictEqual(isTimeRange({ start: 1e-9, end: 2e-9 }), true);
    });

    test('rejects malformed, non-finite, zero-width, and reversed ranges', () => {
        const invalid: unknown[] = [
            null, undefined, 0, 'range', true, [], {}, { start: 0 }, { end: 1 },
            { start: '0', end: 1 }, { start: 0, end: '1' }, { start: NaN, end: 1 },
            { start: 0, end: NaN }, { start: Infinity, end: 1 }, { start: 0, end: -Infinity },
            { start: 1, end: 1 }, { start: 2, end: 1 }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isTimeRange(candidate), false);
        }
    });
});

suite('protocol isTestPointerEvent', () => {
    test('accepts every pointer event type with valid optional fields', () => {
        for (const event of samplePointerEvents) {
            assert.strictEqual(isTestPointerEvent(event), true, event.type);
            assert.strictEqual(isTestPointerEvent({ ...event, extra: true }), true);
        }
    });

    test('rejects malformed event envelopes and coordinates', () => {
        const invalid: unknown[] = [
            null, undefined, 'pointerdown', 42, true, [], {}, { x: 1 },
            { type: 42, x: 1 }, { type: null, x: 1 }, { type: '', x: 1 },
            { type: 'click', x: 1 }, { type: 'POINTERDOWN', x: 1 },
            { type: 'pointerdown' }, { type: 'pointerdown', x: null },
            { type: 'pointerdown', x: '1' }, { type: 'pointerdown', x: NaN },
            { type: 'pointerdown', x: Infinity }, { type: 'pointerdown', x: -Infinity }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isTestPointerEvent(candidate), false);
        }
    });

    test('rejects malformed optional pointer event fields', () => {
        const invalid: unknown[] = [
            { type: 'pointermove', x: 1, y: '2' }, { type: 'pointermove', x: 1, y: NaN },
            { type: 'pointermove', x: 1, y: null }, { type: 'pointerdown', x: 1, button: '0' },
            { type: 'pointerdown', x: 1, button: Infinity }, { type: 'pointerdown', x: 1, button: null },
            { type: 'wheel', x: 1, deltaY: '10' }, { type: 'wheel', x: 1, deltaY: NaN },
            { type: 'wheel', x: 1, deltaY: null }, { type: 'pointerdown', x: 1, shiftKey: 1 },
            { type: 'pointerdown', x: 1, shiftKey: 'true' }, { type: 'pointerdown', x: 1, shiftKey: null },
            { type: 'pointerdown', x: 1, pointerId: '1' }, { type: 'pointerdown', x: 1, pointerId: NaN },
            { type: 'pointerdown', x: 1, pointerId: null }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isTestPointerEvent(candidate), false);
        }
    });
});

suite('protocol isRangeChangeSource', () => {
    test('accepts every known range change source', () => {
        const sources = ['draw', 'slide', 'resize', 'clear', 'keyboard', 'host', 'api', 'editor'];
        for (const source of sources) {
            assert.strictEqual(isRangeChangeSource(source), true, `source ${source}`);
        }
    });

    test('rejects unknown, differently cased, and non-string sources', () => {
        const invalid: unknown[] = [
            '', 'drag', 'DRAW', 'Host', ' host', 'clear ',
            0, 1, null, undefined, true, {}, ['draw']
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isRangeChangeSource(candidate), false);
        }
    });
});

suite('protocol isWebviewToHostMessage', () => {
    test('rejects non-objects, malformed envelopes, and unknown types', () => {
        const invalid: unknown[] = [
            null,
            undefined,
            'ready',
            42,
            true,
            [],
            {},
            { type: 123 },
            { type: null },
            { type: '' },
            { type: 'unknown' },
            { type: 'setRange', range: null },
            { type: 'setData', data: sampleData, range: null, notice: null },
            { type: 'hydrate', snapshot: sampleSnapshot },
            { type: 'zoomToSelection' },
            { type: 'resetZoom' },
            { type: 'testRequestState', requestId: 'req-1' }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts a ready message', () => {
        assert.strictEqual(isWebviewToHostMessage({ type: 'ready' }), true);
    });

    test('accepts rangeChanged messages with every source and nullable range', () => {
        const sources = ['draw', 'slide', 'resize', 'clear', 'keyboard', 'host', 'api', 'editor'];
        for (const source of sources) {
            assert.strictEqual(
                isWebviewToHostMessage({ type: 'rangeChanged', range: { start: 0, end: 1 }, source }),
                true
            );
            assert.strictEqual(
                isWebviewToHostMessage({ type: 'rangeChanged', range: null, source }),
                true
            );
        }
    });

    test('rejects malformed rangeChanged messages', () => {
        const invalid: unknown[] = [
            { type: 'rangeChanged', source: 'draw' }, { type: 'rangeChanged', range: undefined, source: 'draw' },
            { type: 'rangeChanged', range: null }, { type: 'rangeChanged', range: { start: 1, end: 1 }, source: 'draw' },
            { type: 'rangeChanged', range: { start: 2, end: 1 }, source: 'draw' },
            { type: 'rangeChanged', range: { start: 0, end: NaN }, source: 'draw' },
            { type: 'rangeChanged', range: '0..1', source: 'draw' }, { type: 'rangeChanged', range: { start: 0 }, source: 'draw' },
            { type: 'rangeChanged', range: { start: 0, end: 1 }, source: 'drag' },
            { type: 'rangeChanged', range: { start: 0, end: 1 }, source: 'DRAW' },
            { type: 'rangeChanged', range: { start: 0, end: 1 }, source: null },
            { type: 'rangeChanged', range: { start: 0, end: 1 }, source: 42 }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts viewportChanged messages with valid ranges', () => {
        assert.strictEqual(
            isWebviewToHostMessage({ type: 'viewportChanged', viewport: { start: -1, end: 2 } }),
            true
        );
    });

    test('rejects malformed viewportChanged messages', () => {
        const invalid: unknown[] = [
            { type: 'viewportChanged' }, { type: 'viewportChanged', viewport: null },
            { type: 'viewportChanged', viewport: { start: 1, end: 1 } },
            { type: 'viewportChanged', viewport: { start: 2, end: 1 } },
            { type: 'viewportChanged', viewport: { start: 0, end: Infinity } },
            { type: 'viewportChanged', viewport: { start: NaN, end: 1 } },
            { type: 'viewportChanged', viewport: '0..1' }, { type: 'viewportChanged', viewport: [] }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts itemActivated messages with string ids', () => {
        assert.strictEqual(isWebviewToHostMessage({ type: 'itemActivated', id: 'item-1' }), true);
        assert.strictEqual(isWebviewToHostMessage({ type: 'itemActivated', id: '' }), true);
    });

    test('rejects malformed itemActivated messages', () => {
        const invalid: unknown[] = [
            { type: 'itemActivated' },
            { type: 'itemActivated', id: null },
            { type: 'itemActivated', id: 42 },
            { type: 'itemActivated', id: { value: 'item-1' } },
            { type: 'itemActivated', id: true }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts webviewLog messages for every supported level', () => {
        for (const level of ['error', 'warn', 'info']) {
            assert.strictEqual(
                isWebviewToHostMessage({ type: 'webviewLog', level, message: 'message' }),
                true
            );
        }
        assert.strictEqual(
            isWebviewToHostMessage({ type: 'webviewLog', level: 'info', message: '' }),
            true
        );
    });

    test('rejects malformed webviewLog messages', () => {
        const invalid: unknown[] = [
            { type: 'webviewLog', message: 'message' }, { type: 'webviewLog', level: 'debug', message: 'message' },
            { type: 'webviewLog', level: 'ERROR', message: 'message' }, { type: 'webviewLog', level: null, message: 'message' },
            { type: 'webviewLog', level: 1, message: 'message' }, { type: 'webviewLog', level: 'info' },
            { type: 'webviewLog', level: 'info', message: null }, { type: 'webviewLog', level: 'info', message: 42 },
            { type: 'webviewLog', level: 'info', message: {} }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts testState messages with a request id and object state', () => {
        assert.strictEqual(
            isWebviewToHostMessage({ type: 'testState', requestId: 'req-1', state: sampleState }),
            true
        );
        assert.strictEqual(
            isWebviewToHostMessage({ type: 'testState', requestId: '', state: sampleState }),
            true
        );
    });

    test('rejects malformed testState messages', () => {
        const invalid: unknown[] = [
            { type: 'testState', state: sampleState }, { type: 'testState', requestId: 1, state: sampleState },
            { type: 'testState', requestId: null, state: sampleState }, { type: 'testState', requestId: 'req-1' },
            { type: 'testState', requestId: 'req-1', state: null }, { type: 'testState', requestId: 'req-1', state: 'state' },
            { type: 'testState', requestId: 'req-1', state: 42 }, { type: 'testState', requestId: 'req-1', state: true }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('accepts testState with valid range, empty items, string notice, and canvas sizes', () => {
        const state: WebviewTestState = {
            ...sampleState,
            range: { start: 1, end: 2 },
            itemsInRange: [],
            notice: 'ready'
        };
        assert.strictEqual(isWebviewToHostMessage({ type: 'testState', requestId: 'req-2', state }), true);
    });

    test('rejects testState with malformed fields and canvas sizes', () => {
        const withSizes = (canvasSizes: unknown): unknown => ({ ...sampleState, canvasSizes });
        const invalidStates: unknown[] = [
            { ...sampleState, dataId: null }, { ...sampleState, dataId: 42 },
            { ...sampleState, range: undefined }, { ...sampleState, range: { start: 2, end: 1 } },
            { ...sampleState, range: 'range' },
            { ...sampleState, viewport: null }, { ...sampleState, viewport: undefined },
            { ...sampleState, viewport: { start: 0, end: NaN } },
            { ...sampleState, itemsInRange: 'item-1' }, { ...sampleState, itemsInRange: ['item-1', 2] },
            { ...sampleState, notice: undefined }, { ...sampleState, notice: 42 },
            withSizes(undefined), withSizes(null), withSizes('sizes'), withSizes({}),
            withSizes({ main: { width: 800, height: 300 } }),
            withSizes({ main: null, overview: sampleState.canvasSizes.overview }),
            withSizes({ main: { width: 800 }, overview: sampleState.canvasSizes.overview }),
            withSizes({ main: { width: NaN, height: 300 }, overview: sampleState.canvasSizes.overview }),
            withSizes({ main: sampleState.canvasSizes.main, overview: null }),
            withSizes({ main: sampleState.canvasSizes.main, overview: { width: 800, height: Infinity } }),
            withSizes({ main: sampleState.canvasSizes.main, overview: { width: '800', height: 64 } })
        ];
        for (const state of invalidStates) {
            assert.strictEqual(isWebviewToHostMessage({ type: 'testState', requestId: 'req-1', state }), false);
        }
    });

    test('accepts testPointerResult messages with optional error strings', () => {
        for (const error of [undefined, '', 'failed']) {
            assert.strictEqual(
                isWebviewToHostMessage({ type: 'testPointerResult', requestId: 'req-1', ok: true, error }),
                true
            );
        }
        assert.strictEqual(isWebviewToHostMessage({ type: 'testPointerResult', requestId: '', ok: false }), true);
    });

    test('rejects malformed testPointerResult messages', () => {
        const invalid: unknown[] = [
            { type: 'testPointerResult', ok: true },
            { type: 'testPointerResult', requestId: 42, ok: true },
            { type: 'testPointerResult', requestId: 'req-1' },
            { type: 'testPointerResult', requestId: 'req-1', ok: 'true' },
            { type: 'testPointerResult', requestId: 'req-1', ok: true, error: null },
            { type: 'testPointerResult', requestId: 'req-1', ok: true, error: 42 },
            { type: 'testPointerResult', requestId: 'req-1', ok: true, error: {} }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isWebviewToHostMessage(candidate), false);
        }
    });

    test('rejects a type getter that changes before the switch dispatch', () => {
        let accesses = 0;
        const message = {
            get type(): string {
                accesses += 1;
                return accesses < 3 ? 'ready' : 'unknown';
            }
        };
        assert.strictEqual(isWebviewToHostMessage(message), false);
    });
});

suite('protocol isHostToWebviewMessage', () => {
    test('rejects non-objects, malformed envelopes, unknown types, and webview types', () => {
        const invalid: unknown[] = [
            null,
            undefined,
            'ready',
            42,
            true,
            [],
            {},
            { type: 123 },
            { type: null },
            { type: '' },
            { type: 'unknown' },
            { type: 'ready' },
            { type: 'rangeChanged', range: null, source: 'draw' },
            { type: 'viewportChanged', viewport: { start: 0, end: 1 } },
            { type: 'itemActivated', id: 'item-1' },
            { type: 'webviewLog', level: 'info', message: 'message' },
            { type: 'testState', requestId: 'req-1', state: sampleState }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts hydrate messages with an object snapshot', () => {
        assert.strictEqual(isHostToWebviewMessage({ type: 'hydrate', snapshot: sampleSnapshot }), true);
    });

    test('rejects hydrate messages without an object snapshot', () => {
        const invalid: unknown[] = [
            { type: 'hydrate' },
            { type: 'hydrate', snapshot: null },
            { type: 'hydrate', snapshot: 'snapshot' },
            { type: 'hydrate', snapshot: 42 },
            { type: 'hydrate', snapshot: true }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts hydrate snapshots with nullable range/viewport and string notices', () => {
        const snapshot = { data: sampleData, range: null, viewport: null, notice: 'ready' };
        assert.strictEqual(isHostToWebviewMessage({ type: 'hydrate', snapshot }), true);
    });

    test('rejects hydrate snapshots with malformed data, range, viewport, or notice', () => {
        const invalidSnapshots: unknown[] = [
            { range: null, viewport: null, notice: null }, { data: null, range: null, viewport: null, notice: null },
            { data: 'data', range: null, viewport: null, notice: null },
            { data: sampleData, range: undefined, viewport: null, notice: null },
            { data: sampleData, range: { start: 2, end: 1 }, viewport: null, notice: null },
            { data: sampleData, range: null, viewport: undefined, notice: null },
            { data: sampleData, range: null, viewport: { start: 1, end: 1 }, notice: null },
            { data: sampleData, range: null, viewport: null }, { data: sampleData, range: null, viewport: null, notice: 42 },
            { data: sampleData, range: null, viewport: null, notice: {} }
        ];
        for (const snapshot of invalidSnapshots) {
            assert.strictEqual(isHostToWebviewMessage({ type: 'hydrate', snapshot }), false);
        }
    });

    test('accepts setData messages with object data and valid or null ranges', () => {
        assert.strictEqual(
            isHostToWebviewMessage({
                type: 'setData',
                data: sampleData,
                range: { start: 1, end: 2 },
                notice: null
            }),
            true
        );
        assert.strictEqual(
            isHostToWebviewMessage({
                type: 'setData',
                data: sampleData,
                range: null,
                notice: 'loaded'
            }),
            true
        );
    });

    test('rejects setData messages with bad data or range shapes', () => {
        const invalid: unknown[] = [
            { type: 'setData', range: null, notice: null },
            { type: 'setData', data: null, range: null, notice: null },
            { type: 'setData', data: 'data', range: null, notice: null },
            { type: 'setData', data: 42, range: null, notice: null },
            { type: 'setData', data: true, range: null, notice: null },
            { type: 'setData', data: sampleData, notice: null },
            { type: 'setData', data: sampleData, range: undefined, notice: null },
            { type: 'setData', data: sampleData, range: { start: 1, end: 1 }, notice: null },
            { type: 'setData', data: sampleData, range: { start: 2, end: 1 }, notice: null },
            { type: 'setData', data: sampleData, range: { start: 0, end: NaN }, notice: null },
            { type: 'setData', data: sampleData, range: '0..1', notice: null }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('rejects setData messages with malformed notices', () => {
        for (const notice of [undefined, 42, true, {}, []]) {
            assert.strictEqual(
                isHostToWebviewMessage({ type: 'setData', data: sampleData, range: null, notice }),
                false
            );
        }
        assert.strictEqual(
            isHostToWebviewMessage({ type: 'setData', data: sampleData, range: null }),
            false
        );
    });

    test('accepts setRange messages with a valid or null range', () => {
        assert.strictEqual(
            isHostToWebviewMessage({ type: 'setRange', range: { start: 0, end: 1 } }),
            true
        );
        assert.strictEqual(isHostToWebviewMessage({ type: 'setRange', range: null }), true);
    });

    test('rejects malformed setRange messages', () => {
        const invalid: unknown[] = [
            { type: 'setRange' },
            { type: 'setRange', range: undefined },
            { type: 'setRange', range: { start: 1, end: 1 } },
            { type: 'setRange', range: { start: 2, end: 1 } },
            { type: 'setRange', range: { start: 0, end: Infinity } },
            { type: 'setRange', range: { start: NaN, end: 1 } },
            { type: 'setRange', range: '0..1' },
            { type: 'setRange', range: 42 },
            { type: 'setRange', range: [] }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts setViewport messages with a valid or null viewport', () => {
        assert.strictEqual(
            isHostToWebviewMessage({ type: 'setViewport', viewport: { start: -1, end: 2 } }),
            true
        );
        assert.strictEqual(isHostToWebviewMessage({ type: 'setViewport', viewport: null }), true);
    });

    test('rejects malformed setViewport messages', () => {
        const invalid: unknown[] = [
            { type: 'setViewport' },
            { type: 'setViewport', viewport: undefined },
            { type: 'setViewport', viewport: { start: 1, end: 1 } },
            { type: 'setViewport', viewport: { start: 2, end: 1 } },
            { type: 'setViewport', viewport: { start: 0, end: NaN } },
            { type: 'setViewport', viewport: '0..1' },
            { type: 'setViewport', viewport: 42 }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts setNotice messages with a string or null notice', () => {
        assert.strictEqual(isHostToWebviewMessage({ type: 'setNotice', notice: 'hello' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'setNotice', notice: '' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'setNotice', notice: null }), true);
    });

    test('rejects malformed setNotice messages', () => {
        const invalid: unknown[] = [
            { type: 'setNotice' },
            { type: 'setNotice', notice: undefined },
            { type: 'setNotice', notice: 42 },
            { type: 'setNotice', notice: true },
            { type: 'setNotice', notice: {} },
            { type: 'setNotice', notice: [] }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts zoomToSelection and resetZoom messages', () => {
        assert.strictEqual(isHostToWebviewMessage({ type: 'zoomToSelection' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'resetZoom' }), true);
    });

    test('accepts testRequestState messages with a string request id', () => {
        assert.strictEqual(isHostToWebviewMessage({ type: 'testRequestState', requestId: 'req-1' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'testRequestState', requestId: '' }), true);
    });

    test('rejects malformed testRequestState messages', () => {
        const invalid: unknown[] = [
            { type: 'testRequestState' },
            { type: 'testRequestState', requestId: null },
            { type: 'testRequestState', requestId: 42 },
            { type: 'testRequestState', requestId: true },
            { type: 'testRequestState', requestId: {} }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });

    test('accepts testPointer messages for main and overview targets', () => {
        for (const target of ['main', 'overview']) {
            assert.strictEqual(
                isHostToWebviewMessage({
                    type: 'testPointer',
                    requestId: 'req-1',
                    target,
                    events: samplePointerEvents
                }),
                true,
                target
            );
        }
        assert.strictEqual(
            isHostToWebviewMessage({ type: 'testPointer', requestId: '', target: 'main', events: [] }),
            true
        );
    });

    test('rejects malformed testPointer messages and events', () => {
        const invalid: unknown[] = [
            { type: 'testPointer', target: 'main', events: [] },
            { type: 'testPointer', requestId: 42, target: 'main', events: [] },
            { type: 'testPointer', requestId: 'req-1', events: [] },
            { type: 'testPointer', requestId: 'req-1', target: 'canvas', events: [] },
            { type: 'testPointer', requestId: 'req-1', target: 'main' },
            { type: 'testPointer', requestId: 'req-1', target: 'main', events: 'none' },
            { type: 'testPointer', requestId: 'req-1', target: 'main', events: [{ type: 'pointerdown', x: NaN }] },
            { type: 'testPointer', requestId: 'req-1', target: 'main', events: [{ type: 'click', x: 1 }] }
        ];
        for (const candidate of invalid) {
            assert.strictEqual(isHostToWebviewMessage(candidate), false);
        }
    });
});
