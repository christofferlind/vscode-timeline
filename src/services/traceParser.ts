import type { ParsedTrace, TraceAdapter, TraceParseContext } from '../adapters/traceAdapter.js';
import { jsonTraceAdapter } from '../adapters/jsonTraceAdapter.js';
import { lineTraceAdapter } from '../adapters/lineTraceAdapter.js';

export function parseSelection(
    text: string,
    context: TraceParseContext = {},
    adapters: readonly TraceAdapter[] = [jsonTraceAdapter, lineTraceAdapter]
): ParsedTrace | null {
    if (typeof text !== 'string' || text.trim() === '') {
        return null;
    }

    for (const adapter of adapters) {
        let parsed: ParsedTrace | null = null;
        try {
            parsed = adapter.parse(text, context);
        } catch {
            parsed = null;
        }
        if (parsed !== null && parsed.items.length > 0) {
            return parsed;
        }
    }

    return null;
}
