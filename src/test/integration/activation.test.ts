import * as assert from 'assert';
import * as vscode from 'vscode';
import type { TimelineApi } from '../../services/api.js';
import { getApi, setFollowEditorSelection, waitFor } from '../testUtils/integrationHelpers.js';

suite('Timeline sample trace command', () => {
    test('loads the expanded sample trace from the command', async () => {
        await setFollowEditorSelection(true);
        const api: TimelineApi = await getApi();

        await vscode.commands.executeCommand('vscodeTimeline.loadSampleTrace');
        await waitFor(
            () => api.getData().sourceKind === 'sample' && api.getData().items.length === 16,
            3000,
            'sample trace loaded from command'
        );
        const data = api.getData();
        assert.strictEqual(data.id, 'sample-trace');
        assert.strictEqual(data.title, 'Sample Trace');
        assert.deepStrictEqual(data.domain, { start: 550e-9, end: 1600e-9 });
        assert.deepStrictEqual(
            Array.from(new Set(data.items.map((item) => item.lane))),
            ['Low Level', 'High Level', 'System']
        );
        assert.strictEqual(api.getSelection(), null);
        assert.deepStrictEqual(api.getSelectedItems(), []);
    });
});
