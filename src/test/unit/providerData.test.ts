import * as assert from 'assert';
import type {
    TimelineData,
    TimelineDataProviderInfo,
    TimelineSourceKind
} from '../../shared/timelineTypes.js';
import { formatSourceLabel } from '../../shared/sourceLabel.js';
import { buildStatusTooltip, formatDataSubtitle } from '../../services/statusText.js';
import { normalizeTimelineData } from '../../services/dataValidation.js';

function createBaseData(overrides?: Partial<TimelineData>): TimelineData {
    return {
        id: 'data-1',
        title: 'Data',
        sourceKind: 'provider',
        items: [
            {
                id: 'item-1',
                label: 'Item',
                lane: 'Events',
                start: 0,
                end: 1
            }
        ],
        ...overrides
    };
}

function createProviderData(provider?: unknown): TimelineData {
    const data: Record<string, unknown> = {
        ...createBaseData(),
        sourceKind: 'provider'
    };
    if (provider !== undefined) {
        data.provider = provider;
    }
    return data as unknown as TimelineData;
}

function createProviderInput(
    provider?: unknown,
    overrides?: Record<string, unknown>
): Record<string, unknown> {
    const input: Record<string, unknown> = {
        id: 'provider-data',
        title: 'Provider Data',
        sourceKind: 'provider',
        items: [
            {
                id: 'item-1',
                label: 'Item',
                lane: 'Events',
                start: 0,
                end: 1
            }
        ],
        ...overrides
    };
    if (provider !== undefined) {
        input.provider = provider;
    }
    return input;
}

suite('formatSourceLabel', () => {
    test('formats provider display names with trimming', () => {
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: 'example.gpx', displayName: 'GPX tracks' })),
            'Extension: GPX tracks'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: '  example.gpx  ', displayName: '  GPX tracks  ' })),
            'Extension: GPX tracks'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData({ displayName: '\tGPX Tracks\n' })),
            'Extension: GPX Tracks'
        );
    });

    test('falls back to the generic provider label when the display name is blank or absent', () => {
        assert.strictEqual(formatSourceLabel(createProviderData()), 'Extension data');
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: 'example.gpx' })),
            'Extension data'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: 'example.gpx', displayName: '' })),
            'Extension data'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: 'example.gpx', displayName: '   ' })),
            'Extension data'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: '   ', displayName: '\t\n' })),
            'Extension data'
        );
        assert.strictEqual(
            formatSourceLabel(createProviderData(undefined)),
            'Extension data'
        );
    });

    test('handles malformed provider metadata defensively', () => {
        const malformedProviders: unknown[] = [
            null,
            'provider',
            42,
            true,
            [],
            {},
            { id: 'example.gpx', displayName: null },
            { id: 'example.gpx', displayName: 42 },
            { id: 'example.gpx', displayName: true },
            { id: 'example.gpx', displayName: {} },
            { id: 'example.gpx', displayName: ['GPX tracks'] }
        ];
        for (const provider of malformedProviders) {
            assert.strictEqual(
                formatSourceLabel(createProviderData(provider)),
                'Extension data',
                JSON.stringify(provider)
            );
        }
    });

    test('keeps existing source labels unchanged', () => {
        assert.strictEqual(formatSourceLabel(createBaseData({ sourceKind: 'sample' })), 'Sample trace');
        assert.strictEqual(formatSourceLabel(createBaseData({ sourceKind: 'selection' })), 'Editor selection');
        assert.strictEqual(formatSourceLabel(createBaseData({ sourceKind: 'api' })), 'Extension API');
        assert.strictEqual(formatSourceLabel(createBaseData({ sourceKind: 'empty' })), 'No data');
        assert.strictEqual(
            formatSourceLabel(createProviderData({ id: 'example.gpx', displayName: 'GPX tracks' })),
            'Extension: GPX tracks'
        );
        assert.strictEqual(
            formatSourceLabel(createBaseData({
                sourceKind: 'sample',
                provider: { id: 'example.gpx', displayName: 'GPX tracks' }
            })),
            'Sample trace'
        );
    });

    test('falls back to Timeline for an unknown source kind', () => {
        const unknownData = {
            ...createBaseData(),
            sourceKind: 'mystery'
        } as unknown as TimelineData;
        assert.strictEqual(formatSourceLabel(unknownData), 'Timeline');
    });
});

suite('provider status text', () => {
    test('formats provider subtitles with trim and fallback', () => {
        assert.strictEqual(
            formatDataSubtitle(createProviderData({ id: 'example.gpx', displayName: '  GPX tracks  ' })),
            'Extension: GPX tracks'
        );
        assert.strictEqual(
            formatDataSubtitle(createProviderData({ id: 'example.gpx', displayName: '   ' })),
            'Extension data'
        );
        assert.strictEqual(formatDataSubtitle(createProviderData()), 'Extension data');
    });

    test('keeps existing subtitle labels', () => {
        assert.strictEqual(formatDataSubtitle(createBaseData({ sourceKind: 'sample' })), 'Sample trace');
        assert.strictEqual(formatDataSubtitle(createBaseData({ sourceKind: 'selection' })), 'Editor selection');
        assert.strictEqual(formatDataSubtitle(createBaseData({ sourceKind: 'api' })), 'Extension API');
        assert.strictEqual(formatDataSubtitle(createBaseData({ sourceKind: 'empty' })), 'No data');
    });

    test('builds a status tooltip with the provider label', () => {
        const data = createBaseData({
            title: 'GPX Tracks',
            provider: { id: 'example.gpx', displayName: '  GPX tracks  ' }
        });
        const tooltip = buildStatusTooltip(data, { start: 0, end: 1 });
        assert.deepStrictEqual(tooltip.split('\n'), [
            'GPX Tracks',
            'Extension: GPX tracks',
            '1 point',
            '1 selected · 0.0 ns – 1.0 s',
            'Click to focus the Timeline view.'
        ]);
    });

    test('builds a status tooltip with the fallback provider label', () => {
        const data = createBaseData({
            title: 'Untitled',
            provider: { id: 'example.gpx', displayName: '   ' }
        });
        const lines = buildStatusTooltip(data, null).split('\n');
        assert.strictEqual(lines[0], 'Untitled');
        assert.strictEqual(lines[1], 'Extension data');
        assert.strictEqual(lines[2], '1 point');
    });
});

suite('normalizeTimelineData provider metadata', () => {
    test('preserves provider source kind and trims valid provider metadata', () => {
        const inputProvider = { id: '  example.gpx  ', displayName: '  GPX tracks  ' };
        const input = createProviderInput(inputProvider);
        const normalized = normalizeTimelineData(input);

        assert.strictEqual(normalized.sourceKind, 'provider');
        assert.deepStrictEqual(normalized.provider, { id: 'example.gpx', displayName: 'GPX tracks' });
        assert.notStrictEqual(normalized.provider, inputProvider);
    });

    test('returns fresh provider snapshots decoupled from input and defaults', () => {
        const inputProvider = { id: ' input ', displayName: ' Input ' };
        const normalizedFromInput = normalizeTimelineData(createProviderInput(inputProvider));
        const providerFromInput = normalizedFromInput.provider;
        assert.ok(providerFromInput !== undefined);
        assert.notStrictEqual(providerFromInput, inputProvider);
        providerFromInput.id = 'changed';
        providerFromInput.displayName = 'Changed';
        assert.strictEqual(inputProvider.id, ' input ');
        assert.strictEqual(inputProvider.displayName, ' Input ');

        const defaultsProvider = { id: ' def ', displayName: ' Default ' };
        const normalizedFromDefaults = normalizeTimelineData(createProviderInput(), {
            provider: defaultsProvider
        });
        const providerFromDefaults = normalizedFromDefaults.provider;
        assert.ok(providerFromDefaults !== undefined);
        assert.notStrictEqual(providerFromDefaults, defaultsProvider);
        assert.deepStrictEqual(providerFromDefaults, { id: 'def', displayName: 'Default' });
        providerFromDefaults.id = 'changed';
        providerFromDefaults.displayName = 'Changed';
        assert.strictEqual(defaultsProvider.id, ' def ');
        assert.strictEqual(defaultsProvider.displayName, ' Default ');
    });

    test('prefers valid input provider metadata over valid defaults', () => {
        const normalized = normalizeTimelineData(
            createProviderInput({ id: 'input-id', displayName: 'Input Name' }),
            { provider: { id: 'default-id', displayName: 'Default Name' } }
        );

        assert.deepStrictEqual(normalized.provider, {
            id: 'input-id',
            displayName: 'Input Name'
        });
    });

    test('falls back to valid defaults when input provider metadata is incomplete or malformed', () => {
        const defaultsProvider = { id: '  default-id  ', displayName: '  Default Name  ' };
        const invalidInputProviders: unknown[] = [
            undefined,
            null,
            'provider',
            42,
            true,
            [],
            {},
            { id: 'input-id' },
            { displayName: 'Input Name' },
            { id: '   ', displayName: 'Input Name' },
            { id: 'input-id', displayName: '   ' },
            { id: 42, displayName: 'Input Name' },
            { id: 'input-id', displayName: 42 },
            { id: null, displayName: 'Input Name' },
            { id: 'input-id', displayName: null }
        ];

        for (const inputProvider of invalidInputProviders) {
            const input = createProviderInput();
            if (inputProvider !== undefined) {
                input.provider = inputProvider;
            }
            const normalized = normalizeTimelineData(input, { provider: defaultsProvider });
            assert.strictEqual(normalized.sourceKind, 'provider');
            assert.deepStrictEqual(
                normalized.provider,
                { id: 'default-id', displayName: 'Default Name' },
                JSON.stringify(inputProvider)
            );
            assert.notStrictEqual(normalized.provider, defaultsProvider);
        }
    });

    test('does not merge partial provider metadata across input and defaults', () => {
        const defaultsComplete = { id: 'default-id', displayName: 'Default Name' };
        const fromCompleteDefaults = normalizeTimelineData(
            createProviderInput({ id: 'input-id', displayName: '   ' }),
            { provider: defaultsComplete }
        );
        assert.deepStrictEqual(fromCompleteDefaults.provider, defaultsComplete);

        const omittedInputIdMissing = normalizeTimelineData(
            createProviderInput({ id: 'input-id' }),
            { provider: { id: '', displayName: 'Default Name' } }
        );
        assert.strictEqual('provider' in omittedInputIdMissing, false);

        const omittedDefaultsIdMissing = normalizeTimelineData(
            createProviderInput({ id: '   ', displayName: 'Input Name' }),
            { provider: { id: 'default-id', displayName: '   ' } }
        );
        assert.strictEqual('provider' in omittedDefaultsIdMissing, false);

        const omittedBothPartial = normalizeTimelineData(
            createProviderInput({ id: 'input-id' }),
            {
                provider: { displayName: 'Default Name' } as unknown as TimelineDataProviderInfo
            }
        );
        assert.strictEqual('provider' in omittedBothPartial, false);
    });

    test('omits provider metadata when neither input nor defaults provider is fully valid', () => {
        const cases: Array<{ inputProvider: unknown; defaultsProvider: unknown }> = [
            { inputProvider: null, defaultsProvider: null },
            { inputProvider: {}, defaultsProvider: {} },
            { inputProvider: { id: 'input-id', displayName: '' }, defaultsProvider: { id: '', displayName: 'Default Name' } },
            { inputProvider: { id: 'input-id', displayName: 42 }, defaultsProvider: 'invalid' },
            { inputProvider: 42, defaultsProvider: { id: 'default-id', displayName: '   ' } }
        ];

        for (const { inputProvider, defaultsProvider } of cases) {
            const normalized = normalizeTimelineData(createProviderInput(inputProvider), {
                provider: defaultsProvider as TimelineDataProviderInfo | undefined
            });
            assert.strictEqual(normalized.sourceKind, 'provider');
            assert.strictEqual(
                'provider' in normalized,
                false,
                JSON.stringify({ inputProvider, defaultsProvider })
            );
        }
    });

    test('omits provider metadata for provider source kind without valid metadata', () => {
        const missingMetadata = normalizeTimelineData(createProviderInput());
        assert.strictEqual(missingMetadata.sourceKind, 'provider');
        assert.strictEqual('provider' in missingMetadata, false);

        const partialMetadata = normalizeTimelineData(
            createProviderInput({ id: 'input-id' }),
            { sourceKind: 'provider' }
        );
        assert.strictEqual(partialMetadata.sourceKind, 'provider');
        assert.strictEqual('provider' in partialMetadata, false);

        const defaultsWithoutProvider = normalizeTimelineData(createProviderInput(), {
            sourceKind: 'provider'
        });
        assert.strictEqual(defaultsWithoutProvider.sourceKind, 'provider');
        assert.strictEqual('provider' in defaultsWithoutProvider, false);
    });

    test('drops valid provider metadata when the resulting source kind is not provider', () => {
        const provider = { id: 'input-id', displayName: 'Input Name' };
        const sourceKinds: TimelineSourceKind[] = ['sample', 'selection', 'api', 'empty'];

        for (const sourceKind of sourceKinds) {
            const normalized = normalizeTimelineData(
                createProviderInput(provider, { sourceKind })
            );
            assert.strictEqual(normalized.sourceKind, sourceKind);
            assert.strictEqual('provider' in normalized, false, sourceKind);
        }

        const inputApi = normalizeTimelineData(createProviderInput(provider, { sourceKind: 'api' }));
        assert.strictEqual('provider' in inputApi, false);

        const inputWinsSourceKind = normalizeTimelineData(
            createProviderInput(provider, { sourceKind: 'selection' }),
            { sourceKind: 'provider', provider: { id: 'default-id', displayName: 'Default Name' } }
        );
        assert.strictEqual(inputWinsSourceKind.sourceKind, 'selection');
        assert.strictEqual('provider' in inputWinsSourceKind, false);

        const invalidInputSourceKind = normalizeTimelineData(
            createProviderInput(provider, { sourceKind: 'mystery' }),
            { sourceKind: 'sample', provider: { id: 'default-id', displayName: 'Default Name' } }
        );
        assert.strictEqual(invalidInputSourceKind.sourceKind, 'sample');
        assert.strictEqual('provider' in invalidInputSourceKind, false);

        const normalizedApi = normalizeTimelineData({
            id: 'api-data',
            sourceKind: 'api',
            provider,
            items: []
        });
        assert.strictEqual(normalizedApi.sourceKind, 'api');
        assert.strictEqual('provider' in normalizedApi, false);
    });

    test('accepts provider as a source kind from defaults', () => {
        const normalized = normalizeTimelineData(
            createProviderInput(undefined, { sourceKind: 'mystery' }),
            {
                sourceKind: 'provider',
                provider: { id: ' default-id ', displayName: ' Default Name ' }
            }
        );
        assert.strictEqual(normalized.sourceKind, 'provider');
        assert.deepStrictEqual(normalized.provider, {
            id: 'default-id',
            displayName: 'Default Name'
        });

        const minimal = normalizeTimelineData({}, {
            sourceKind: 'provider',
            provider: { id: ' default-id ', displayName: ' Default Name ' }
        });
        assert.strictEqual(minimal.id, 'timeline-data');
        assert.strictEqual(minimal.title, 'Timeline');
        assert.strictEqual(minimal.sourceKind, 'provider');
        assert.deepStrictEqual(minimal.provider, {
            id: 'default-id',
            displayName: 'Default Name'
        });
        assert.deepStrictEqual(minimal.items, []);
        assert.strictEqual('domain' in minimal, false);
        assert.strictEqual('sourceUri' in minimal, false);
    });

    test('keeps existing normalization behavior for provider data', () => {
        const input = createProviderInput(
            { id: 'example.gpx', displayName: 'GPX tracks' },
            {
                id: '  gpx-data  ',
                title: '  GPX Tracks  ',
                domain: { start: 0, end: 5 },
                items: [
                    { start: 4, end: 2 },
                    { id: 'explicit', label: '  Explicit  ', lane: '  Track  ', start: 1, end: 3 }
                ]
            }
        );
        const normalized = normalizeTimelineData(input);

        assert.strictEqual(normalized.id, 'gpx-data');
        assert.strictEqual(normalized.title, 'GPX Tracks');
        assert.deepStrictEqual(normalized.domain, { start: 0, end: 5 });
        assert.notStrictEqual(normalized.domain, input.domain);
        assert.deepStrictEqual(normalized.items, [
            {
                id: 'gpx-data:1',
                label: 'Item 1',
                lane: 'Events',
                start: 2,
                end: 4
            },
            {
                id: 'explicit',
                label: 'Explicit',
                lane: 'Track',
                start: 1,
                end: 3
            }
        ]);

        const withoutDomain = normalizeTimelineData({
            sourceKind: 'provider',
            items: [{ start: 0, end: 1 }],
            provider: { id: 'example.gpx', displayName: 'GPX tracks' }
        });
        assert.strictEqual('domain' in withoutDomain, false);
        assert.deepStrictEqual(withoutDomain.provider, {
            id: 'example.gpx',
            displayName: 'GPX tracks'
        });
    });

    test('omits provider metadata for malformed input with non-provider source kind', () => {
        const malformedInputs: unknown[] = [null, undefined, 'text', 42, []];
        for (const input of malformedInputs) {
            const normalized = normalizeTimelineData(input);
            assert.strictEqual(normalized.sourceKind, 'api');
            assert.strictEqual('provider' in normalized, false);
        }

        const withDefaults = normalizeTimelineData('text', {
            sourceKind: 'api',
            provider: { id: 'default-id', displayName: 'Default Name' }
        });
        assert.strictEqual(withDefaults.sourceKind, 'api');
        assert.strictEqual('provider' in withDefaults, false);
    });
});
