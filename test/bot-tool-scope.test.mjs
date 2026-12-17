import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictPersonalAssistantToolScope } from '../src/bot-tool-scope.mjs';

test('PA 的 scoped 守卫拒绝原生执行和子代理，呈现仅保留电脑/私有工具，不写全局上下文', async () => {
  let guard, filter, view;
  const tools = { restrict: value => assert.deepEqual(value, { allow: [] }), setHosts: value => { view = value; }, guard: value => { guard = value; } };
  restrictPersonalAssistantToolScope({ ctx: { get: name => name === 'tools' ? tools : undefined, on: (name, handler) => { if (name === 'system-prompt/assemble') filter = handler; } } }, 'writer', { getPolicy: () => ({ mode: 'denylist', allow: [], deny: [], requireApproval: [] }) });
  for (const name of ['bash', 'read', 'write', 'edit', 'glob', 'grep', 'subagent', 'subagent_fork', 'skill', 'run_code', 'cua', 'cua_run_code']) assert.match(guard({ name }), /^PERSONAL_ASSISTANT_HOST_TOOL_FORBIDDEN:/u);
  assert.equal(guard({ name: 'cloud_bash' }), undefined);
  assert.equal(guard({ name: 'bot_memory_save' }), undefined);
  const entries = ['bash', 'cua_run_code', 'cloud_bash', 'bot_memory_search'].map(name => ({ name }));
  view.include({ getAll: () => entries, get: name => entries.find(tool => tool.name === name) });
  assert.deepEqual(view.getAll().map(row => row.name), ['cloud_bash', 'bot_memory_search']);
  assert.equal(view.get('cua_run_code'), undefined);
  assert.equal(view.get('cloud_bash'), entries[2]);
  const result = await filter({}, {}, async () => ({ sections: [{ name: 'computer-use:dsh-cua' }, { name: 'pa-bot' }] }));
  assert.deepEqual(result.sections, [{ name: 'pa-bot' }]);
});

test('本机预设只接受原生 CUA 程序及其内部操作，不接受云端工具或沙箱提权', async () => {
  const { apply } = await import('../src/local-computer.mjs');
  let guard;
  apply({ tools: { restrict: value => assert.deepEqual(value, { allow: [] }), guard: fn => { guard = fn; } }, systemPrompt: { section() {} } });
  assert.equal(guard({ name: 'cua_run_code', arguments: { code: 'await cua.getCapabilities()' } }), undefined);
  assert.equal(guard({ name: 'cua', parent: { token: Symbol() } }), undefined);
  for (const name of ['cloud_computer', 'cloud_bash', 'bash', 'cua', 'run_code']) assert.ok(guard({ name }));
  assert.ok(guard({ name: 'cua_run_code', arguments: { sandbox_permissions: 'danger-full-access' } }));
});
