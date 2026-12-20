import { expect, it, vi } from 'vitest';
import { execFile, type ChildProcess, type ExecFileException } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { prepareToolCatalog, restrictCatalog } from '../../src/adapters/codex/tool-policy';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));
vi.mock('node:fs/promises', () => ({ writeFile: vi.fn() }));

function mockBundledCatalog(models: Record<string, unknown>[]) {
  vi.mocked(execFile).mockImplementation(((...args: unknown[]) => {
    const callback = args.at(-1) as (error: ExecFileException | null, stdout: string, stderr: string) => void;
    callback(null, JSON.stringify({ models }), '');
    return {} as ChildProcess;
  }) as typeof execFile);
}

async function preparedCatalog(model?: string) {
  await prepareToolCatalog('/codex', '/tmp', {}, model);
  const data = vi.mocked(writeFile).mock.calls.at(-1)?.[1];
  return JSON.parse(String(data)) as { models: Record<string, unknown>[] };
}

it.each([
  ['ENOENT', '', '找不到 Codex CLI'],
  ['EACCES', '', '没有执行权限'],
  [127, 'env: node: No such file or directory', '找不到 Node.js'],
  [2, "error: unrecognized subcommand 'models'", '请更新 CLI'],
  [1, 'private configuration details', '退出码 1'],
])('reports the specific startup failure (%s) without raw diagnostics', async (code, stderr, message) => {
  vi.mocked(execFile).mockImplementation(((...args: unknown[]) => {
    const callback = args.at(-1) as (error: Error, stdout: string, stderr: string) => void;
    callback(Object.assign(new Error('private installation details'), { code }), '', stderr);
    return {} as ChildProcess;
  }) as typeof execFile);
  await expect(prepareToolCatalog('/codex', '/tmp', {})).rejects.toThrow(message);
  await expect(prepareToolCatalog('/codex', '/tmp', {})).rejects.not.toThrow('private');
});

it('removes model-supplied tool capabilities without changing model identity', () => {
  const result = restrictCatalog({ models: [{ slug: 'synthetic', context_window: 123,
    apply_patch_tool_type: 'freeform', experimental_supported_tools: ['custom'], supports_search_tool: true }] });
  expect(result.models[0]).toMatchObject({ slug: 'synthetic', context_window: 123,
    apply_patch_tool_type: null, experimental_supported_tools: [], supports_search_tool: false });
  expect(() => restrictCatalog({})).toThrow();
});

it('preserves real web capability only on explicit web requests', () => {
  const catalog = restrictCatalog({ models: [{ slug: 'with-web', supports_search_tool: true, apply_patch_tool_type: 'freeform' },
    { slug: 'without-web', supports_search_tool: false }] }, true);
  expect(catalog.models[0]).toMatchObject({ supports_search_tool: true, apply_patch_tool_type: null, experimental_supported_tools: [] });
  expect(catalog.models[1]?.supports_search_tool).toBe(false);
});

it('accepts an existing bundled slug without cloning it', async () => {
  const models: Record<string, unknown>[] = [{ slug: 'gpt-6.1-sol', context_window: 321 }];
  mockBundledCatalog(models);
  const catalog = await preparedCatalog('gpt-6.1-sol');
  expect(catalog.models.map(entry => entry.slug)).toEqual(['gpt-6.1-sol']);
});

it('clones only the exact xiao/gpt-6.1-sol alias from restricted base metadata', async () => {
  const models: Record<string, unknown>[] = [{ slug: 'gpt-6.1-sol', context_window: 321, apply_patch_tool_type: 'freeform',
    experimental_supported_tools: ['custom'], supports_search_tool: true }];
  mockBundledCatalog(models);
  const catalog = await preparedCatalog('xiao/gpt-6.1-sol');
  expect(catalog.models.map(entry => entry.slug)).toEqual(['gpt-6.1-sol', 'xiao/gpt-6.1-sol']);
  expect(catalog.models[0]).toMatchObject({ slug: 'gpt-6.1-sol', context_window: 321,
    apply_patch_tool_type: null, experimental_supported_tools: [], supports_search_tool: false });
  expect(catalog.models[1]).toMatchObject({ slug: 'xiao/gpt-6.1-sol', context_window: 321,
    apply_patch_tool_type: null, experimental_supported_tools: [], supports_search_tool: false });
});

it.each(['other/gpt-6.1-sol', 'xiao/gpt-6.1-sol-mini', 'gpt-6.1-sol-mini'])('rejects an unknown prefix or model: %s', async model => {
  mockBundledCatalog([{ slug: 'gpt-6.1-sol' }]);
  await expect(prepareToolCatalog('/codex', '/tmp', {}, model)).rejects.toThrow('不在本机 CLI 内置目录中');
  expect(writeFile).not.toHaveBeenCalled();
});

it('rejects the xiao alias when the bundled base model is missing', async () => {
  mockBundledCatalog([{ slug: 'gpt-6.1-astra' }]);
  await expect(prepareToolCatalog('/codex', '/tmp', {}, 'xiao/gpt-6.1-sol')).rejects.toThrow('不在本机 CLI 内置目录中');
  expect(writeFile).not.toHaveBeenCalled();
});
