import * as assert from 'assert';
import type { TimelineData, TimelineItem } from '../../shared/timelineTypes.js';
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
        items: [createItem('a', 10, 20), createItem('b', 20, 30)],
        ...overrides
    };
}

function createProviderData(overrides: Partial<TimelineData> = {}): TimelineData {
    return createData({
        id: 'provider-trace',
        sourceKind: 'provider',
        provider: { id: 'test.provider', displayName: 'Test Provider' },
        ...overrides
    });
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

suite('TimelineController provider setData', () => {
    test('resets an active range and notice with provider source and rangeChanged true', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 }, initialNotice: 'old' });
        controller.setViewport({ start: 20, end: 80 });
        const events = collectEvents(controller);
        const nextData = createProviderData();
        controller.setData(nextData, { origin: 'provider', notice: null });
        assert.strictEqual(controller.getData(), nextData);
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(controller.getViewport(), null);
        assert.strictEqual(controller.getNotice(), null);
        assert.strictEqual(events.length, 1);
        const event = events[0];
        assert.strictEqual(event.reason, 'data');
        assert.strictEqual(event.origin, 'provider');
        assert.strictEqual(event.source, 'provider');
        assert.strictEqual(event.dataChanged, true);
        assert.strictEqual(event.rangeChanged, true);
        assert.strictEqual(event.snapshot.data, nextData);
        assert.deepStrictEqual(event.snapshot.range, null);
        assert.deepStrictEqual(event.snapshot.viewport, null);
        assert.strictEqual(event.snapshot.notice, null);
    });

    test('reports rangeChanged false when no range existed and still resets notice', () => {
        const controller = createController({ initialNotice: 'old' });
        const events = collectEvents(controller);
        const nextData = createProviderData({ id: 'provider-trace-2' });
        controller.setData(nextData, { origin: 'provider' });
        assert.strictEqual(controller.getData(), nextData);
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(controller.getNotice(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'data');
        assert.strictEqual(events[0].origin, 'provider');
        assert.strictEqual(events[0].source, 'provider');
        assert.strictEqual(events[0].dataChanged, true);
        assert.strictEqual(events[0].rangeChanged, false);
        assert.strictEqual(events[0].snapshot.data, nextData);
        assert.strictEqual(events[0].snapshot.range, null);
        assert.strictEqual(events[0].snapshot.notice, null);
    });
});

suite('TimelineController provider setRange', () => {
    test('uses provider source by default for a non-null range', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setRange({ start: 10, end: 20 }, { origin: 'provider' });
        assert.deepStrictEqual(controller.getRange(), { start: 10, end: 20 });
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'range');
        assert.strictEqual(events[0].origin, 'provider');
        assert.strictEqual(events[0].source, 'provider');
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[0].dataChanged, false);
        assert.deepStrictEqual(events[0].snapshot.range, { start: 10, end: 20 });
    });

    test('clamps a provider-origin range before emitting', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setRange({ start: -10, end: 20 }, { origin: 'provider' });
        assert.deepStrictEqual(controller.getRange(), { start: 0, end: 20 });
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].source, 'provider');
        assert.deepStrictEqual(events[0].snapshot.range, { start: 0, end: 20 });
    });

    test('uses clear source for provider-origin clearRange and setRange(null)', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        controller.clearRange({ origin: 'provider' });
        assert.strictEqual(controller.getRange(), null);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].reason, 'range');
        assert.strictEqual(events[0].origin, 'provider');
        assert.strictEqual(events[0].source, 'clear');
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[0].snapshot.range, null);
        controller.setRange({ start: 10, end: 20 }, { origin: 'provider' });
        controller.setRange(null, { origin: 'provider' });
        assert.strictEqual(events.length, 3);
        assert.strictEqual(events[2].origin, 'provider');
        assert.strictEqual(events[2].source, 'clear');
        assert.strictEqual(events[2].rangeChanged, true);
        assert.strictEqual(events[2].snapshot.range, null);
    });
});

suite('TimelineController non-provider origins', () => {
    test('keeps host, api, and editor setData source mapping', () => {
        const controller = createController({ initialRange: { start: 10, end: 20 } });
        const events = collectEvents(controller);
        controller.setData(createData({ id: 'host-data' }), { origin: 'host' });
        controller.setData(createData({ id: 'api-data' }), { origin: 'api' });
        controller.setData(createData({ id: 'editor-data' }), { origin: 'editor' });
        assert.strictEqual(events.length, 3);
        assert.strictEqual(events[0].origin, 'host');
        assert.strictEqual(events[0].source, 'host');
        assert.strictEqual(events[0].rangeChanged, true);
        assert.strictEqual(events[1].origin, 'api');
        assert.strictEqual(events[1].source, 'api');
        assert.strictEqual(events[1].rangeChanged, false);
        assert.strictEqual(events[2].origin, 'editor');
        assert.strictEqual(events[2].source, 'editor');
        assert.strictEqual(events[2].rangeChanged, false);
    });

    test('keeps host, api, editor, and clear default range sources', () => {
        const controller = createController();
        const events = collectEvents(controller);
        controller.setRange({ start: 10, end: 20 });
        controller.setRange({ start: 20, end: 30 }, { origin: 'api' });
        controller.setRange({ start: 30, end: 40 }, { origin: 'editor' });
        controller.clearRange();
        assert.strictEqual(events.length, 4);
        assert.strictEqual(events[0].source, 'host');
        assert.strictEqual(events[1].source, 'api');
        assert.strictEqual(events[2].source, 'editor');
        assert.strictEqual(events[3].source, 'clear');
    });
});
