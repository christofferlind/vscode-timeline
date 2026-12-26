import * as assert from 'assert';
import type { TimeRange, TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
import type { TimelineChangeEvent, TimelineControllerOptions } from '../../timeline/timelineController.js';
import { TimelineController } from '../../timeline/timelineController.js';

function createItem(id: string, start: number, end: number): TimelineItem {
    return { id, label: id, lane: 'Lane A', start, end };
}

function createData(overrides: Partial<TimelineData> = {}): TimelineData {
    return {
        id: 'trace-1',
        title: 'Trace One',
        sourceKind: 'selection',
        domain: { start: 0, end: 100 },
        items: [
            createItem('a', 10, 20),
            createItem('b', 20, 30),
            createItem('c', 10, 15),
            createItem('d', 50, 60),
            createItem('reversed', 40, 35)
        ],
        ...overrides
    };
}

function createController(overrides: Partial<TimelineControllerOptions> = {}): TimelineController {
    return new TimelineController({ initialData: createData(), ...overrides });
}

function collectEvents(controller: TimelineController): TimelineChangeEvent[] {
    const events: TimelineChangeEvent[] = [];
    controller.subscribe((event) => {
        events.push(event);
    });
    return events;
}

function selectedIds(controller: TimelineController): string[] {
    return controller.getSelectedItems().map((item) => item.id);
}

suite('TimelineController constructor', () => {
    test('stores data and defaults range, viewport, and notice', () => {
        const data = createData();
        const controller = new TimelineController({ initialData: data });
        assert.strictEqual(controller.getData(), data);
        assert.strictEqual(controller.getSnapshot().data, data);
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(controller.getViewport(), null);
        assert.strictEqual(controller.getNotice(), null);
        assert.deepStrictEqual(controller.getDomain(), { start: 0, end: 100 });
    });
    test('clamps and normalizes the initial range', () => {
        const clamped = createController({ initialRange: { start: -20, end: 40 } });
        assert.deepStrictEqual(clamped.getRange(), { start: 0, end: 40 });
        const reversed = createController({ initialRange: { start: 80, end: 20 } });
        assert.deepStrictEqual(reversed.getRange(), { start: 20, end: 80 });
    });
    test('drops an initial range without domain overlap', () => {
        const controller = createController({ initialRange: { start: 200, end: 300 } });
        assert.strictEqual(controller.getRange(), null);
    });
    test('stores the initial notice and keeps viewport null', () => {
        const withNotice = createController({ initialRange: { start: 10, end: 20 }, initialNotice: 'ready' });
        assert.strictEqual(withNotice.getNotice(), 'ready');
        assert.strictEqual(withNotice.getViewport(), null);
        const withoutNotice = createController({ initialNotice: null });
        assert.strictEqual(withoutNotice.getNotice(), null);
    });
    test('derives the domain from items and falls back for empty data', () => {
        const derived = new TimelineController({
            initialData: createData({ domain: undefined, items: [createItem('x', 5, 25)] })
        });
        assert.deepStrictEqual(derived.getDomain(), { start: 5, end: 25 });
        const empty = new TimelineController({ initialData: createData({ domain: undefined, items: [] }) });
        assert.deepStrictEqual(empty.getDomain(), { start: 0, end: 1 });
    });
});

suite('TimelineController snapshot and copies', () => {
    test('returns fresh snapshot objects with the same data reference', () => {
        const data = createData();
        const controller = new TimelineController({ initialData: data });
        const first = controller.getSnapshot();
        const second = controller.getSnapshot();
        assert.notStrictEqual(first, second);
        assert.strictEqual(first.data, data);
    });
    test('mutating a snapshot does not change controller state', () => {
        const controller = createController();
        controller.setRange({ start: 10, end: 20 });
        controller.setViewport({ start: 5, end: 50 });
        const snapshot = controller.getSnapshot();
        assert.ok(snapshot.range);
        assert.ok(snapshot.viewport);
        snapshot.range.start = 99;
        snapshot.range.end = 100;
        snapshot.viewport.start = 1;
        snapshot.viewport.end = 2;
        snapshot.notice = 'mutated';
        assert.deepStrictEqual(controller.getRange(), { start: 10, end: 20 });
        assert.deepStrictEqual(controller.getViewport(), { start: 5, end: 50 });
        assert.strictEqual(controller.getNotice(), null);
    });
    test('getRange and getViewport return copies and ignore caller mutation', () => {
        const controller = createController();
        const input: TimeRange = { start: 10, end: 20 };
        controller.setRange(input);
        controller.setViewport({ start: 5, end: 50 });
        input.start = 70;
        input.end = 90;
        const range = controller.getRange();
        const viewport = controller.getViewport();
        assert.ok(range);
        assert.ok(viewport);
        assert.notStrictEqual(range, controller.getRange());
        assert.notStrictEqual(viewport, controller.getViewport());
        range.end = 40;
        viewport.end = 45;
        assert.deepStrictEqual(controller.getRange(), { start: 10, end: 20 });
        assert.deepStrictEqual(controller.getViewport(), { start: 5, end: 50 });
    });
    test('keeps null range and viewport as null', () => {
        const controller = createController();
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(controller.getViewport(), null);
        assert.strictEqual(controller.getSnapshot().range, null);
        assert.strictEqual(controller.getSnapshot().viewport, null);
    });
});

suite('TimelineController setData', () => {
    test('replaces data and resets range, viewport, and notice by default', () => {
        const controller = createController();
        controller.setRange({ start: 10, end: 20 });
        controller.setViewport({ start: 5, end: 50 });
        controller.setNotice('old');
        const nextData = createData({ id: 'trace-2', domain: { start: 20, end: 80 } });
        controller.setData(nextData);
        assert.strictEqual(controller.getData(), nextData);
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(controller.getViewport(), null);
        assert.strictEqual(controller.getNotice(), null);
        assert.deepStrictEqual(controller.getDomain(), { start: 20, end: 80 });
    });
    test('emits a data event with expected flags, origin, and notice', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        const nextData = createData({ id: 'trace-2', domain: { start: 30, end: 80 } });
        controller.setData(nextData, { origin: 'api', notice: 'loaded' });
        assert.strictEqual(events.length, 1);
        const event = events[0];
        assert.strictEqual(event.reason, 'data');
        assert.strictEqual(event.origin, 'api');
        assert.strictEqual(event.source, 'api');
        assert.strictEqual(event.dataChanged, true);
        assert.strictEqual(event.rangeChanged, true);
        assert.strictEqual(event.snapshot.data, nextData);
        assert.strictEqual(event.snapshot.notice, 'loaded');
        assert.strictEqual(event.snapshot.range, null);
        assert.strictEqual(event.snapshot.viewport, null);
    });
    test('defaults origin to host and reports rangeChanged false for null range', () => {
        const controller = createController({ initialNotice: 'previous' });
        const events = collectEvents(controller);
        controller.setData(createData({ id: 'trace-2' }));
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].origin, 'host');
        assert.strictEqual(events[0].dataChanged, true);
        assert.strictEqual(events[0].rangeChanged, false);
        assert.strictEqual(controller.getNotice(), null);
    });
    test('always emits even when called with the same data', () => {
        const data = createData();
        const controller = new TimelineController({ initialData: data });
        const events = collectEvents(controller);
        controller.setData(data);
        controller.setData(data);
        assert.strictEqual(events.length, 2);
        assert.strictEqual(events[0].reason, 'data');
        assert.strictEqual(events[1].reason, 'data');
        assert.strictEqual(events[0].snapshot.data, data);
    });
    test('preserves and clamps the range within the new domain', () => {
        const controller = createController({ initialRange: { start: 20, end: 80 } });
        const events = collectEvents(controller);
        const nextData = createData({ id: 'trace-2', domain: { start: 30, end: 60 } });
        controller.setData(nextData, { preserveRange: true });
        assert.deepStrictEqual(controller.getRange(), { start: 30, end: 60 });
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].rangeChanged, true);
        assert.deepStrictEqual(events[0].snapshot.range, { start: 30, end: 60 });
    });
    test('clears the range with preserveRange when there is no overlap', () => {
        const controller = createController({ initialRange: { start: 0, end: 10 } });
        const events = collectEvents(controller);
        controller.setData(createData({ id: 'trace-2', domain: { start: 50, end: 100 } }), { preserveRange: true });
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[0].snapshot.range, null);
    });
    test('keeps an identical preserved range and reports rangeChanged false', () => {
        const controller = createController({ initialRange: { start: 30, end: 60 } });
        const events = collectEvents(controller);
        controller.setData(createData({ id: 'trace-2', domain: { start: 30, end: 60 } }), { preserveRange: true });
        assert.deepStrictEqual(controller.getRange(), { start: 30, end: 60 });
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].dataChanged, true);
        assert.strictEqual(events[0].rangeChanged, false);
    });
    test('resets range when preserveRange is false and always resets viewport', () => {
        const reset = createController({ initialRange: { start: 30, end: 60 } });
        reset.setData(createData({ id: 'trace-2' }), { preserveRange: false });
        assert.strictEqual(reset.getRange(), null);
        const preserved = createController({ initialRange: { start: 30, end: 60 } });
        preserved.setViewport({ start: 30, end: 50 });
        preserved.setData(createData({ id: 'trace-2', domain: { start: 20, end: 80 } }), { preserveRange: true });
        assert.strictEqual(preserved.getViewport(), null);
        assert.deepStrictEqual(preserved.getRange(), { start: 30, end: 60 });
    });
    test('sets explicit notice, clears it with null, and honors webview/editor origins', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setData(createData({ id: 'trace-2' }), { origin: 'webview', notice: 'explicit' });
        assert.strictEqual(controller.getNotice(), 'explicit');
        controller.setData(createData({ id: 'trace-3' }), { origin: 'editor', notice: null });
        assert.strictEqual(controller.getNotice(), null);
        assert.strictEqual(events.length, 2);
        assert.strictEqual(events[0].origin, 'webview');
        assert.strictEqual(events[0].source, 'host');
        assert.strictEqual(events[1].origin, 'editor');
        assert.strictEqual(events[1].source, 'editor');
    });
});

suite('TimelineController setRange', () => {
    test('normalizes a reversed range', () => {
        const controller = createController();
        controller.setRange({ start: 80, end: 20 });
        assert.deepStrictEqual(controller.getRange(), { start: 20, end: 80 });
    });
    test('clamps a range to domain bounds', () => {
        const controller = createController();
        controller.setRange({ start: -10, end: 50 });
        assert.deepStrictEqual(controller.getRange(), { start: 0, end: 50 });
        controller.setRange({ start: 80, end: 150 });
        assert.deepStrictEqual(controller.getRange(), { start: 80, end: 100 });
    });
    test('returns null when a range has no overlap with the domain', () => {
        const controller = createController();
        controller.setRange({ start: 200, end: 300 });
        assert.strictEqual(controller.getRange(), null);
        controller.setRange({ start: 100, end: 120 });
        assert.strictEqual(controller.getRange(), null);
        controller.setRange({ start: -50, end: 0 });
        assert.strictEqual(controller.getRange(), null);
    });
    test('ignores an equal range and null when already null without emitting', () => {
        const controller = createController();
        const emptyEvents = collectEvents(controller);
        controller.setRange(null);
        assert.strictEqual(emptyEvents.length, 0);
        controller.setRange({ start: 10, end: 20 });
        const events = collectEvents(controller);
        controller.setRange({ start: 10, end: 20 });
        controller.setRange({ start: 0, end: 20 });
        assert.deepStrictEqual(controller.getRange(), { start: 0, end: 20 });
        controller.setRange({ start: -10, end: 20 });
        assert.strictEqual(events.length, 1);
    });
    test('emits a range event with flags and origin/source defaults', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setRange({ start: 10, end: 20 });
        controller.setRange({ start: 20, end: 30 }, { origin: 'webview' });
        controller.setRange({ start: 30, end: 40 }, { origin: 'api' });
        controller.setRange({ start: 40, end: 50 }, { origin: 'editor' });
        assert.strictEqual(events.length, 4);
        const event = events[0];
        assert.strictEqual(event.reason, 'range');
        assert.strictEqual(event.origin, 'host');
        assert.strictEqual(event.source, 'host');
        assert.strictEqual(event.dataChanged, false);
        assert.strictEqual(event.rangeChanged, true);
        assert.deepStrictEqual(event.snapshot.range, { start: 10, end: 20 });
        assert.strictEqual(events[1].origin, 'webview');
        assert.strictEqual(events[1].source, 'host');
        assert.strictEqual(events[2].origin, 'api');
        assert.strictEqual(events[2].source, 'api');
        assert.strictEqual(events[3].origin, 'editor');
        assert.strictEqual(events[3].source, 'editor');
    });
    test('prefers an explicit source option over defaults', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setRange({ start: 10, end: 20 }, { origin: 'webview', source: 'draw' });
        controller.setRange({ start: 20, end: 30 }, { origin: 'api', source: 'keyboard' });
        controller.setRange(null, { origin: 'editor', source: 'keyboard' });
        assert.strictEqual(events.length, 3);
        assert.strictEqual(events[0].source, 'draw');
        assert.strictEqual(events[1].source, 'keyboard');
        assert.strictEqual(events[2].source, 'keyboard');
    });
    test('uses clear source when range becomes null', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        controller.setRange(null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'range');
        assert.strictEqual(events[0].origin, 'host');
        assert.strictEqual(events[0].source, 'clear');
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[0].snapshot.range, null);
        controller.setRange({ start: 10, end: 20 });
        controller.setRange(null, { origin: 'api' });
        controller.setRange({ start: 10, end: 20 });
        controller.setRange(null, { origin: 'editor' });
        assert.strictEqual(events.length, 5);
        assert.strictEqual(events[2].origin, 'api');
        assert.strictEqual(events[2].source, 'clear');
        assert.strictEqual(events[4].origin, 'editor');
        assert.strictEqual(events[4].source, 'clear');
    });
});

suite('TimelineController clearRange', () => {
    test('clears the range with host origin and clear source', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        controller.clearRange();
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'range');
        assert.strictEqual(events[0].origin, 'host');
        assert.strictEqual(events[0].source, 'clear');
        assert.strictEqual(events[0].dataChanged, false);
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[0].snapshot.range, null);
    });
    test('honors custom origin and source options', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        controller.clearRange({ origin: 'api' });
        controller.setRange({ start: 10, end: 20 });
        controller.clearRange({ origin: 'webview', source: 'keyboard' });
        assert.strictEqual(events.length, 3);
        assert.strictEqual(events[0].origin, 'api');
        assert.strictEqual(events[0].source, 'clear');
        assert.strictEqual(events[2].origin, 'webview');
        assert.strictEqual(events[2].source, 'keyboard');
    });
    test('does not emit when the range is already null', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.clearRange();
        assert.strictEqual(events.length, 0);
    });
});

suite('TimelineController setViewport', () => {
    test('clamps the viewport to the domain preserving span', () => {
        const controller = createController();
        controller.setViewport({ start: -20, end: 40 });
        assert.deepStrictEqual(controller.getViewport(), { start: 0, end: 60 });
        controller.setViewport({ start: 80, end: 150 });
        assert.deepStrictEqual(controller.getViewport(), { start: 30, end: 100 });
    });
    test('falls back to the full domain for an invalid viewport', () => {
        const controller = createController();
        controller.setViewport({ start: 50, end: 10 });
        assert.deepStrictEqual(controller.getViewport(), { start: 0, end: 100 });
        controller.setViewport({ start: Number.NaN, end: 50 });
        assert.deepStrictEqual(controller.getViewport(), { start: 0, end: 100 });
    });
    test('emits a viewport event with flags, host source, and origins', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setViewport({ start: 10, end: 40 });
        controller.setViewport({ start: 20, end: 50 }, { origin: 'webview' });
        controller.setViewport({ start: 30, end: 60 }, { origin: 'api' });
        assert.strictEqual(events.length, 3);
        const event = events[0];
        assert.strictEqual(event.reason, 'viewport');
        assert.strictEqual(event.origin, 'host');
        assert.strictEqual(event.source, 'host');
        assert.strictEqual(event.dataChanged, false);
        assert.strictEqual(event.rangeChanged, false);
        assert.deepStrictEqual(event.snapshot.viewport, { start: 10, end: 40 });
        assert.strictEqual(event.snapshot.range, null);
        assert.strictEqual(events[1].origin, 'webview');
        assert.strictEqual(events[1].source, 'host');
        assert.strictEqual(events[2].origin, 'api');
        assert.strictEqual(events[2].source, 'host');
    });
    test('ignores an equal viewport without emitting', () => {
        const controller = createController();
        controller.setViewport({ start: 0, end: 40 });
        const events = collectEvents(controller);
        controller.setViewport({ start: 0, end: 40 });
        controller.setViewport({ start: -20, end: 20 });
        assert.strictEqual(events.length, 0);
    });
    test('resets the viewport to null once and leaves the range untouched', () => {
        const controller = createController({ initialRange: { start: 20, end: 30 } });
        controller.setViewport({ start: 10, end: 40 });
        const events = collectEvents(controller);
        controller.setViewport(null);
        assert.strictEqual(controller.getViewport(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'viewport');
        assert.strictEqual(events[0].snapshot.viewport, null);
        assert.strictEqual(events[0].rangeChanged, false);
        assert.deepStrictEqual(events[0].snapshot.range, { start: 20, end: 30 });
        controller.setViewport(null);
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(controller.getRange(), { start: 20, end: 30 });
    });
});

suite('TimelineController setNotice', () => {
    test('emits a notice event with flags and defaults', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setNotice('hello');
        assert.strictEqual(controller.getNotice(), 'hello');
        assert.strictEqual(events.length, 1);
        const event = events[0];
        assert.strictEqual(event.reason, 'notice');
        assert.strictEqual(event.origin, 'host');
        assert.strictEqual(event.source, 'host');
        assert.strictEqual(event.dataChanged, false);
        assert.strictEqual(event.rangeChanged, false);
        assert.strictEqual(event.snapshot.notice, 'hello');
    });
    test('ignores an identical notice and null when already null', () => {
        const controller = createController();
        const initialEvents = collectEvents(controller);
        controller.setNotice(null);
        assert.strictEqual(initialEvents.length, 0);
        controller.setNotice('hello');
        const events = collectEvents(controller);
        controller.setNotice('hello');
        assert.strictEqual(events.length, 0);
    });
    test('honors the origin option and replaces the notice', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setNotice('first', { origin: 'api' });
        controller.setNotice('second');
        assert.strictEqual(events.length, 2);
        assert.strictEqual(events[0].origin, 'api');
        assert.strictEqual(events[0].source, 'host');
        assert.strictEqual(events[1].origin, 'host');
        assert.strictEqual(events[1].snapshot.notice, 'second');
    });
    test('clears the notice to null and emits once', () => {
        const controller = createController({ initialNotice: 'start' });
        const events = collectEvents(controller);
        controller.setNotice(null);
        controller.setNotice(null);
        assert.strictEqual(controller.getNotice(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'notice');
        assert.strictEqual(events[0].snapshot.notice, null);
    });
});

suite('TimelineController getSelectedItems', () => {
    test('returns an empty array when range is null or items are empty', () => {
        assert.deepStrictEqual(createController().getSelectedItems(), []);
        const empty = createController({
            initialData: createData({ items: [] }),
            initialRange: { start: 0, end: 100 }
        });
        assert.deepStrictEqual(empty.getSelectedItems(), []);
    });
    test('filters overlapping items and sorts by start, end, then id', () => {
        const controller = createController({ initialRange: { start: 10, end: 40 } });
        assert.deepStrictEqual(selectedIds(controller), ['c', 'a', 'b', 'reversed']);
    });
    test('includes items touching boundaries and handles reversed items', () => {
        const controller = createController();
        controller.setRange({ start: 15, end: 20 });
        assert.deepStrictEqual(selectedIds(controller), ['c', 'a', 'b']);
        controller.setRange({ start: 30, end: 35 });
        assert.deepStrictEqual(selectedIds(controller), ['b', 'reversed']);
        controller.setRange({ start: 35, end: 36 });
        assert.deepStrictEqual(selectedIds(controller), ['reversed']);
    });
    test('sorts ties by id when start and end match', () => {
        const controller = createController({
            initialData: createData({
                items: [
                    createItem('z', 5, 10),
                    createItem('y', 5, 10),
                    createItem('w', 5, 12),
                    createItem('x', 5, 10)
                ]
            }),
            initialRange: { start: 0, end: 100 }
        });
        assert.deepStrictEqual(selectedIds(controller), ['x', 'y', 'z', 'w']);
    });
    test('returns empty when no items overlap and updates on range changes', () => {
        const controller = createController({ initialRange: { start: 61, end: 70 } });
        assert.deepStrictEqual(controller.getSelectedItems(), []);
        controller.setRange({ start: 10, end: 20 });
        assert.deepStrictEqual(selectedIds(controller), ['c', 'a', 'b']);
        controller.setRange({ start: 50, end: 60 });
        assert.deepStrictEqual(selectedIds(controller), ['d']);
        controller.clearRange();
        assert.deepStrictEqual(controller.getSelectedItems(), []);
    });
});

suite('TimelineController subscribe', () => {
    test('notifies multiple listeners with distinct event objects', () => {
        const controller = createController();
        const first: TimelineChangeEvent[] = [];
        const second: TimelineChangeEvent[] = [];
        controller.subscribe((event) => first.push(event));
        controller.subscribe((event) => second.push(event));
        controller.setRange({ start: 10, end: 20 });
        assert.strictEqual(first.length, 1);
        assert.strictEqual(second.length, 1);
        assert.notStrictEqual(first[0], second[0]);
        assert.deepStrictEqual(first[0].snapshot.range, { start: 10, end: 20 });
        assert.deepStrictEqual(second[0].snapshot.range, { start: 10, end: 20 });
    });
    test('stops notifying after unsubscribe and tolerates repeated calls', () => {
        const controller = createController();
        const events: TimelineChangeEvent[] = [];
        const unsubscribe = controller.subscribe((event) => events.push(event));
        controller.setRange({ start: 10, end: 20 });
        unsubscribe();
        unsubscribe();
        controller.setRange({ start: 30, end: 40 });
        assert.strictEqual(events.length, 1);
        assert.deepStrictEqual(events[0].snapshot.range, { start: 10, end: 20 });
    });
    test('delivers once when the same listener subscribes twice', () => {
        const controller = createController();
        const events: TimelineChangeEvent[] = [];
        const listener = (event: TimelineChangeEvent): void => {
            events.push(event);
        };
        controller.subscribe(listener);
        controller.subscribe(listener);
        controller.setNotice('once');
        assert.strictEqual(events.length, 1);
    });
    test('finishes the current emit when a listener unsubscribes another', () => {
        const controller = createController();
        const firstEvents: TimelineChangeEvent[] = [];
        const secondEvents: TimelineChangeEvent[] = [];
        let unsubscribeSecond = (): void => undefined;
        controller.subscribe((event) => {
            firstEvents.push(event);
            unsubscribeSecond();
        });
        unsubscribeSecond = controller.subscribe((event) => {
            secondEvents.push(event);
        });
        controller.setNotice('one');
        assert.strictEqual(firstEvents.length, 1);
        assert.strictEqual(secondEvents.length, 1);
        controller.setNotice('two');
        assert.strictEqual(firstEvents.length, 2);
        assert.strictEqual(secondEvents.length, 1);
    });
    test('isolates event snapshots between listeners', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const observed: TimelineChangeEvent[] = [];
        controller.subscribe((event) => {
            if (event.snapshot.range) {
                event.snapshot.range.start = 999;
            }
        });
        controller.subscribe((event) => observed.push(event));
        controller.setNotice('changed');
        assert.strictEqual(observed.length, 1);
        const range = observed[0].snapshot.range;
        assert.ok(range);
        assert.strictEqual(range.start, 10);
        assert.deepStrictEqual(controller.getRange(), { start: 10, end: 20 });
    });
    test('does not throw with no listeners subscribed', () => {
        const controller = createController();
        controller.setRange({ start: 10, end: 20 });
        controller.setViewport({ start: 10, end: 20 });
        controller.setNotice('note');
        controller.setData(createData({ id: 'trace-2' }));
        assert.strictEqual(controller.getData().id, 'trace-2');
    });
});
