import type { TimelineData } from './timelineTypes.js';

function formatProviderSourceLabel(data: TimelineData): string {
    const displayName: unknown = data.provider?.displayName;
    if (typeof displayName !== 'string') {
        return 'Extension data';
    }

    const trimmed = displayName.trim();
    if (trimmed === '') {
        return 'Extension data';
    }

    return `Extension: ${trimmed}`;
}

export function formatSourceLabel(data: TimelineData): string {
    switch (data.sourceKind) {
        case 'sample':
            return 'Sample trace';
        case 'selection':
            return 'Editor selection';
        case 'api':
            return 'Extension API';
        case 'empty':
            return 'No data';
        case 'provider':
            return formatProviderSourceLabel(data);
        default:
            return 'Timeline';
    }
}
