import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Timeline extension smoke', () => {
    test('activates the extension and returns the API', async () => {
        const extension = vscode.extensions.getExtension('local.vscode-timeline');
        assert.ok(extension, 'extension should exist');
        const api = await extension.activate();
        assert.ok(api);
    });
});
