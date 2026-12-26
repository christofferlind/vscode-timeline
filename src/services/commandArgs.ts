export function extractItemId(value: unknown): string | null {
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : null;
    }

    if (typeof value === 'object' && value !== null && 'itemId' in value) {
        const itemId = (value as { itemId?: unknown }).itemId;
        if (typeof itemId === 'string') {
            const trimmed = itemId.trim();
            return trimmed.length > 0 ? trimmed : null;
        }
    }

    return null;
}
