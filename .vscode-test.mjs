import fs from 'node:fs';
import { defineConfig } from '@vscode/test-cli';

const localExecutable = process.env.VSCODE_TEST_EXECUTABLE ?? '/usr/share/codium/codium';

const config = {
    files: 'out/test/integration/**/*.test.js',
    extensionDevelopmentPath: '.',
    launchArgs: [
        '--disable-extensions',
        '--disable-gpu',
        '--no-sandbox',
        '--skip-welcome',
        '--skip-release-notes',
        '--disable-workspace-trust'
    ],
    mocha: {
        ui: 'tdd',
        timeout: 30000,
        color: true
    }
};

if (fs.existsSync(localExecutable)) {
    config.useInstallation = { fromPath: localExecutable };
}

export default defineConfig(config);
