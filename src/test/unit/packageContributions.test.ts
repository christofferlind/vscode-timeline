import * as assert from 'assert';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface MenuEntry {
    command: string;
    when?: string;
    group?: string;
}

interface PackageContributions {
    version: string;
    contributes: {
        commands: Array<{ command: string; title: string; category: string; icon?: string }>;
        menus: Record<string, MenuEntry[]>;
    };
}

function readPackage(): PackageContributions {
    const packagePath = path.resolve(__dirname, '..', '..', '..', 'package.json');
    return JSON.parse(fs.readFileSync(packagePath, 'utf8')) as PackageContributions;
}

suite('package contributions', () => {
    test('declares all timeline commands', () => {
        const pkg = readPackage();
        const commandIds = pkg.contributes.commands.map((command) => command.command);
        for (const expected of [
            'vscodeTimeline.focus',
            'vscodeTimeline.loadSampleTrace',
            'vscodeTimeline.clearData',
            'vscodeTimeline.zoomToSelection',
            'vscodeTimeline.zoomIn',
            'vscodeTimeline.zoomOut',
            'vscodeTimeline.clearZoom',
            'vscodeTimeline.clearSelection',
            'vscodeTimeline.zoomToItem',
            'vscodeTimeline.revealItem'
        ]) {
            assert.ok(commandIds.includes(expected), `missing command ${expected}`);
        }
        const titles = new Map(
            pkg.contributes.commands.map((command) => [command.command, command.title])
        );
        assert.strictEqual(titles.get('vscodeTimeline.clearData'), 'Clear Data');
        assert.strictEqual(titles.get('vscodeTimeline.clearZoom'), 'Clear Zoom');
        assert.strictEqual(titles.get('vscodeTimeline.zoomIn'), 'Zoom In');
        assert.strictEqual(titles.get('vscodeTimeline.zoomOut'), 'Zoom Out');
    });

    test('contributes view title and webview context menus', () => {
        const pkg = readPackage();
        const viewTitle = pkg.contributes.menus['view/title'] ?? [];
        const webviewContext = pkg.contributes.menus['webview/context'] ?? [];
        const viewTitleCommands = viewTitle.map((entry) => entry.command);
        const contextCommands = webviewContext.map((entry) => entry.command);

        for (const expected of [
            'vscodeTimeline.zoomToSelection',
            'vscodeTimeline.zoomIn',
            'vscodeTimeline.zoomOut',
            'vscodeTimeline.clearZoom',
            'vscodeTimeline.clearSelection',
            'vscodeTimeline.loadSampleTrace',
            'vscodeTimeline.clearData'
        ]) {
            assert.ok(viewTitleCommands.includes(expected), `view/title missing ${expected}`);
        }
        for (const expected of [
            'vscodeTimeline.zoomToItem',
            'vscodeTimeline.zoomToSelection',
            'vscodeTimeline.zoomIn',
            'vscodeTimeline.zoomOut',
            'vscodeTimeline.clearZoom',
            'vscodeTimeline.clearSelection',
            'vscodeTimeline.revealItem',
            'vscodeTimeline.loadSampleTrace',
            'vscodeTimeline.clearData'
        ]) {
            assert.ok(contextCommands.includes(expected), `webview/context missing ${expected}`);
        }

        const selectionEntry = viewTitle.find(
            (entry) => entry.command === 'vscodeTimeline.clearSelection'
        );
        assert.ok(selectionEntry?.when?.includes('vscodeTimeline.hasSelection'));
        const pointEntry = webviewContext.find(
            (entry) => entry.command === 'vscodeTimeline.zoomToItem'
        );
        assert.ok(pointEntry?.when?.includes("webviewSection == 'point'"));
        const loadSampleEntry = webviewContext.find(
            (entry) => entry.command === 'vscodeTimeline.loadSampleTrace'
        );
        assert.ok(loadSampleEntry?.when?.includes("webviewId == 'vscodeTimeline.timelineView'"));
    });

    test('all menu commands are contributed by the extension', () => {
        const pkg = readPackage();
        const commandIds = new Set(pkg.contributes.commands.map((command) => command.command));
        for (const [menuId, entries] of Object.entries(pkg.contributes.menus)) {
            for (const entry of entries) {
                assert.ok(
                    commandIds.has(entry.command),
                    `${menuId} references unregistered command ${entry.command}`
                );
            }
        }
    });

    test('keeps the package and lockfile versions in sync', () => {
        const pkg = readPackage();
        const lockPath = path.resolve(__dirname, '..', '..', '..', 'package-lock.json');
        const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as {
            version: string;
            packages: Record<string, { version?: string }>;
        };
        assert.strictEqual(pkg.version, lock.version);
        assert.strictEqual(lock.packages['']?.version, pkg.version);
        assert.strictEqual(/^\d+\.\d+\.\d+$/.test(pkg.version), true);
    });
});
