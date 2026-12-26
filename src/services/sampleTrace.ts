import type { TimelineData } from '../shared/timelineTypes.js';

export const SAMPLE_TRACE_ID = 'sample-trace';

export function createSampleTrace(): TimelineData {
    return {
        id: SAMPLE_TRACE_ID,
        title: 'Sample Trace',
        sourceKind: 'sample',
        domain: {
            start: 550e-9,
            end: 1150e-9
        },
        items: [
            {
                id: 'sample-1',
                label: 'Item 4',
                lane: 'Low Level',
                start: 560e-9,
                end: 600e-9,
                color: '#c9a227'
            },
            {
                id: 'sample-2',
                label: 'Item 5',
                lane: 'High Level',
                start: 625e-9,
                end: 785e-9,
                color: '#4f5fd6'
            },
            {
                id: 'sample-3',
                label: 'Item 2',
                lane: 'Low Level',
                start: 800e-9,
                end: 830e-9,
                color: '#3fa85f'
            },
            {
                id: 'sample-4',
                label: 'Item 7',
                lane: 'High Level',
                start: 840e-9,
                end: 915e-9,
                color: '#4f5fd6'
            },
            {
                id: 'sample-5',
                label: 'Item 3',
                lane: 'Low Level',
                start: 915e-9,
                end: 970e-9,
                color: '#9aa0a6'
            },
            {
                id: 'sample-6',
                label: 'Item 9',
                lane: 'High Level',
                start: 990e-9,
                end: 1090e-9,
                color: '#4f5fd6'
            },
            {
                id: 'sample-7',
                label: 'Item 12',
                lane: 'Low Level',
                start: 1095e-9,
                end: 1105e-9,
                color: '#c9a227'
            },
            {
                id: 'sample-8',
                label: 'Item 11',
                lane: 'Low Level',
                start: 1120e-9,
                end: 1145e-9,
                color: '#d64545'
            }
        ]
    };
}
