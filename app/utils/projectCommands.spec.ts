import { describe, expect, it } from 'vitest';
import { collectRelativeProjectFiles, detectProjectCommands } from './projectCommands';

describe('detectProjectCommands', () => {
  it('uses the package manager from the lockfile and starts the detected script', async () => {
    const commands = await detectProjectCommands([
      { path: 'package.json', content: JSON.stringify({ scripts: { dev: 'vite' } }) },
      { path: 'pnpm-lock.yaml', content: 'lockfileVersion: 9' },
    ]);

    expect(commands.setupCommand).toBe('pnpm install --no-frozen-lockfile');
    expect(commands.startCommand).toBe('pnpm run dev');
    expect(commands.followupMessage).toBe('');
  });

  it('installs a project with no start script without asking the user what to do', async () => {
    const commands = await detectProjectCommands([
      { path: 'package.json', content: JSON.stringify({ scripts: { test: 'vitest' } }) },
    ]);

    expect(commands.setupCommand).toBe('npm install --no-audit --no-fund');
    expect(commands.startCommand).toBeUndefined();
    expect(commands.followupMessage).toBe('');
  });

  it('detects package files and lockfiles inside an imported repository subfolder', async () => {
    const commands = await detectProjectCommands([
      {
        path: 'apps/web/package.json',
        content: JSON.stringify({ packageManager: 'yarn@4.1.0', scripts: { start: 'vite' } }),
      },
      { path: 'apps/web/yarn.lock', content: '# yarn lockfile' },
    ]);

    expect(commands.setupCommand).toBe('cd "apps/web" && yarn install --non-interactive');
    expect(commands.startCommand).toBe('cd "apps/web" && yarn run start');
  });

  it('starts imported static projects that do not have a package manifest', async () => {
    const commands = await detectProjectCommands([{ path: 'site/index.html', content: '<h1>Hello</h1>' }]);

    expect(commands.setupCommand).toBeUndefined();
    expect(commands.startCommand).toBe('cd "site" && npx --yes serve');
  });

  it('strips /home/project workdir prefixes and ignores node_modules', async () => {
    const relative = collectRelativeProjectFiles({
      '/home/project/package.json': { type: 'file', content: JSON.stringify({ scripts: { dev: 'vite' } }) },
      '/home/project/node_modules/pkg/package.json': { type: 'file', content: '{}' },
      '/home/project/src': { type: 'folder' },
    });

    expect(relative).toEqual([{ path: 'package.json', content: JSON.stringify({ scripts: { dev: 'vite' } }) }]);

    const commands = await detectProjectCommands([
      { path: '/home/project/package.json', content: JSON.stringify({ scripts: { dev: 'vite' } }) },
    ]);
    expect(commands.setupCommand).toBe('npm install --no-audit --no-fund');
    expect(commands.startCommand).toBe('npm run dev');
  });

  it('detects common non-Node repository entrypoints', async () => {
    await expect(
      detectProjectCommands([
        { path: 'requirements.txt', content: 'fastapi' },
        { path: 'main.py', content: 'print("ok")' },
      ]),
    ).resolves.toMatchObject({
      type: 'Python',
      language: 'python',
      setupCommand: 'python -m pip install -r requirements.txt',
      startCommand: 'python main.py',
    });

    await expect(detectProjectCommands([{ path: 'go.mod', content: 'module example' }])).resolves.toMatchObject({
      type: 'Go',
      setupCommand: 'go mod download',
      startCommand: 'go run .',
    });

    await expect(detectProjectCommands([{ path: 'Cargo.toml', content: '[package]' }])).resolves.toMatchObject({
      type: 'Rust',
      setupCommand: 'cargo fetch',
      startCommand: 'cargo run',
    });

    await expect(
      detectProjectCommands([
        { path: 'composer.json', content: '{}' },
        { path: 'artisan', content: '<?php' },
      ]),
    ).resolves.toMatchObject({
      type: 'PHP',
      framework: 'laravel',
      startCommand: 'php artisan serve --host=0.0.0.0 --port=8000',
    });
  });
});
