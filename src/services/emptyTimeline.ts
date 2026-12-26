import type { TimelineData } from '../shared/timelineTypes.js';

export const EMPTY_TIMELINE_ID = 'empty-timeline';

export function createEmptyTimelineData(): TimelineData {
    return {
        id: EMPTY_TIMELINE_ID,
        title: 'Timeline',
        items: [],
        sourceKind: 'empty'
    };
}
