import type { TimeRange } from './timelineTypes.js';
import { isViewportZoomed } from './rangeMath.js';

export interface TimelineWebviewContext {
    webviewSection: 'timeline';
    timelineHasSelection: boolean;
    timelineZoomed: boolean;
    preventDefaultContextMenuItems: boolean;
}

export interface PointWebviewContext {
    webviewSection: 'point';
    itemId: string;
    timelineItemHasSource: boolean;
    timelineHasSelection: boolean;
    timelineZoomed: boolean;
    preventDefaultContextMenuItems: boolean;
}

export function buildTimelineWebviewContext(
    range: TimeRange | null,
    viewport: TimeRange,
    domain: TimeRange
): TimelineWebviewContext {
    return {
        webviewSection: 'timeline',
        timelineHasSelection: range !== null,
        timelineZoomed: isViewportZoomed(viewport, domain),
        preventDefaultContextMenuItems: true
    };
}

export function buildPointWebviewContext(
    itemId: string,
    hasSource: boolean,
    range: TimeRange | null,
    viewport: TimeRange,
    domain: TimeRange
): PointWebviewContext {
    return {
        webviewSection: 'point',
        itemId,
        timelineItemHasSource: hasSource,
        timelineHasSelection: range !== null,
        timelineZoomed: isViewportZoomed(viewport, domain),
        preventDefaultContextMenuItems: true
    };
}
