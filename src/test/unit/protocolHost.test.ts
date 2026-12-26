import * as assert from 'assert';
import type { TimelineData, TimelineSnapshot } from '../../shared/timelineTypes.js';
import type { TestPointerEvent, WebviewTestState } from '../../shared/protocol.js';
import { isHostToWebviewMessage } from '../../shared/protocol.js';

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
    context: {
        webviewSection: 'timeline',
        timelineHasSelection: false,
        timelineZoomed: false
    },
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

    test('accepts zoomToSelection, resetZoom, zoomIn, and zoomOut messages', () => {
        assert.strictEqual(isHostToWebviewMessage({ type: 'zoomToSelection' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'resetZoom' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'zoomIn' }), true);
        assert.strictEqual(isHostToWebviewMessage({ type: 'zoomOut' }), true);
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
