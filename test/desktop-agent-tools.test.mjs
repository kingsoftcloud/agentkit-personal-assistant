import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesktopTool } from '../src/desktop-tools.mjs';
import { createMockComputerBroker } from '../src/computer-broker.mjs';
import { createComputerToolset } from '../src/cloud-computer-tools.mjs';
import { createWorkspaceTool } from '../src/workspace-tools.mjs';
import { registerAutomationTools } from '../src/automation-tools.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('桌面工具返回实际模型图片附件，文本模型在取帧前明确拒绝', async () => {
  const calls = [], saved = [];
  const image = { attachmentId: 'att-test', mediaType: 'image/jpeg', bytes: 3, width: 1280, height: 800 };
  let modalities = ['text'];
  const agent = { options: { provider: 'cloud', model: 'chosen' }, ctx: { get: name => name === 'attachments' ? {
    saveImage: async value => { saved.push(value); return image; },
  } : { resolveModelInfo: async (provider, model) => { assert.equal(provider, 'cloud'); assert.equal(model, 'chosen'); return { inputModalities: modalities }; } } } };
  const tool = createDesktopTool({ agent, withLease: (_, run) => run(async (...args) => { calls.push(args); return { image: { ...image, data: Buffer.from([1, 2, 3]).toString('base64') } }; }) });
  await assert.rejects(tool.execute({ action: 'screenshot' }), /不支持图片/);
  const batch = { action: 'batch', steps: [{ action: 'click', x: 12, y: 34 }, { action: 'screenshot' }] };
  await assert.rejects(tool.execute(batch), /不支持图片/);
  assert.equal(calls.length, 0);
  modalities = ['text', 'image'];
  const value = await tool.execute({ action: 'screenshot' });
  assert.deepEqual(saved[0].data, Buffer.from([1, 2, 3]));
  assert.deepEqual(tool.output.render({}, value).at(-1), { type: 'image', attachment: image });
  assert.equal(calls[0][0], 'desktop.capture');
  assert.deepEqual((await tool.execute(batch)).image, image);
  assert.deepEqual(calls.slice(1).map(([op]) => op), ['desktop.input', 'desktop.capture']);
});

test('工作区文件内容作为数据传入，中文与引号不改变程序，拒绝路径越界', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pa-workspace-tool-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls = [];
  const tool = createWorkspaceTool({ action: async (name, args) => {
    calls.push(name);
    const result = spawnSync('python3', ['-c', args.code], { cwd: root, encoding: 'utf8' });
    return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
  } });
  const text = "你好 😀 '); import os; raise Exception('not code')";
  await tool.execute({ action: 'write', path: 'skills/demo/SKILL.md', text });
  assert.equal(JSON.parse((await tool.execute({ action: 'read', path: 'skills/demo/SKILL.md' })).result).text, text);
  assert.deepEqual(JSON.parse((await tool.execute({ action: 'skills' })).result).skills, ['skills/demo/SKILL.md']);
  await assert.rejects(tool.execute({ action: 'read', path: '../../private' }), /workspace/);
  assert.equal(calls.length, 3);
});

test('日程工具固定 Bot 归属，拒绝未声明时区，并调用真实调度服务适配器', async () => {
  let tool, received;
  registerAutomationTools({ agent: { ctx: { get: () => ({ register: value => { tool = value; } }) } }, botId: 'owner', service: () => async value => { received = value; return { accepted: true }; } });
  await assert.rejects(tool.execute({ action: 'create', runAt: '2026-10-27T12:00:00', input: 'task' }), /timezone/);
  await tool.execute({ action: 'create', runAt: '2026-10-27T12:00:00+08:00', input: 'task', botId: 'other' });
  assert.equal(received.botId, 'owner');
  assert.equal(received.runAt, Date.parse('2026-10-27T04:00:00Z'));
});

test('拖拽作为一个租约绑定批次提交，非法坐标不发送输入', async () => {
  const batches = [];
  const tool = createDesktopTool({ withLease: (_, run) => run(async (_name, value) => { batches.push(value.events); return { accepted: true }; }) });
  await assert.rejects(tool.execute({ action: 'click', x: 1280, y: 0 }), /coordinates/);
  await assert.rejects(tool.execute({ action: 'drag', x: 100, y: 100, toX: 1280, toY: 0 }), /coordinates/);
  assert.equal(batches.length, 0);
  await tool.execute({ action: 'drag', x: 100, y: 100, toX: 200, toY: 200 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 4);
  assert.deepEqual(batches[0].at(-1), { type: 'button', button: 1, action: 'up' });
});

test('云电脑先校验整组步骤，再用同一租约聚焦、合并输入和观察窗口', async t => {
  const mock = createMockComputerBroker({ computerId: 'c' });
  let leases = 0;
  const broker = { ...mock.client, acquireLease: request => { leases++; return mock.client.acquireLease(request); } };
  const tools = createComputerToolset({ broker, assistantId: 'a', botId: 'bot', computerId: 'c' });
  t.after(() => tools.dispose());
  const batch = steps => tools.executeRaw('cloud_computer', { action: 'batch', steps });
  const type = { action: 'type', text: 'Lin' };
  for (const invalid of [
    [], [type, { action: 'batch', steps: [type] }], [type, { action: 'click', x: 1280, y: 12 }],
    [type, { action: 'type', text: 'bad\n' }], [type, { action: 'windows' }, type],
    Array(17).fill(type), Array(9).fill({ action: 'drag', x: 1, y: 2, toX: 3, toY: 4 }),
    [type, { action: 'type', text: 'x'.repeat(16384) }],
  ]) await assert.rejects(batch(invalid), TypeError);
  assert.equal(leases, 0);
  const result = await batch([{ action: 'focus', windowId: '0xab' }, type, { action: 'key', key: 'tab' },
    { action: 'type', text: 'B206' }, { action: 'key', key: 'enter' }, { action: 'windows' }]);
  assert.equal(leases, 1);
  assert.equal(result.completedSteps, 6);
  assert.deepEqual(mock.actions.map(item => item.action), ['desktop.focus', 'desktop.input', 'desktop.windows']);
  assert.deepEqual(mock.actions[1].args.events, [
    { type: 'text', text: 'Lin' }, { type: 'key', key: 'Tab', action: 'tap' },
    { type: 'text', text: 'B206' }, { type: 'key', key: 'Enter', action: 'tap' },
  ]);
});

test('提交输入后取消任务，不再观察也不重发输入', async () => {
  const controller = new AbortController();
  const actions = [];
  const tool = createDesktopTool({ withLease: (_, run) => run(async name => {
    actions.push(name);
    controller.abort();
    return { accepted: true };
  }) });
  await assert.rejects(tool.execute({ action: 'batch', steps: [
    { action: 'type', text: 'Lin' }, { action: 'windows' },
  ] }, { signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(actions, ['desktop.input']);
});
