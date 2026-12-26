import * as assert from 'assert';
import {
    buildPointWebviewContext,
    buildTimelineWebviewContext
} from '../../shared/webviewContext.js';

suite('webviewContext builders', () => {
    const domain = { start: 0, end: 100 };

    test('builds timeline context with selection and zoom flags', () => {
        assert.deepStrictEqual(
            buildTimelineWebviewContext(null, { start: 0, end: 100 }, domain),
            {
                webviewSection: 'timeline',
                timelineHasSelection: false,
                timelineZoomed: false,
                preventDefaultContextMenuItems: true
            }
        );
        assert.deepStrictEqual(
            buildTimelineWebviewContext({ start: 20, end: 30 }, { start: 10, end: 60 }, domain),
            {
                webviewSection: 'timeline',
                timelineHasSelection: true,
                timelineZoomed: true,
                preventDefaultContextMenuItems: true
            }
        );
    });

    test('treats viewports spanning the domain as not zoomed', () => {
        const context = buildTimelineWebviewContext(null, { start: -10, end: 110 }, domain);
        assert.strictEqual(context.timelineZoomed, false);
    });

    test('builds point context with item id, source flag, and shared flags', () => {
        assert.deepStrictEqual(
            buildPointWebviewContext('item-1', true, { start: 20, end: 30 }, { start: 0, end: 50 }, domain),
            {
                webviewSection: 'point',
                itemId: 'item-1',
                timelineItemHasSource: true,
                timelineHasSelection: true,
                timelineZoomed: true,
                preventDefaultContextMenuItems: true
            }
        );
        assert.deepStrictEqual(
            buildPointWebviewContext('item-2', false, null, { start: 0, end: 100 }, domain),
            {
                webviewSection: 'point',
                itemId: 'item-2',
                timelineItemHasSource: false,
                timelineHasSelection: false,
                timelineZoomed: false,
                preventDefaultContextMenuItems: true
            }
        );
    });
});
