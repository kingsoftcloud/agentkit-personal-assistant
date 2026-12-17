/** A DSH preset child, scoped to local PA conversations. CUA is contributed by DSH on the Agent itself. */
export const name = 'personal-assistant-local-computer';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx) {
  ctx.tools.restrict({ allow: [] });
  ctx.tools.guard(({ name, arguments: args, parent }) => {
    if (name !== 'cua_run_code' && !(name === 'cua' && parent)) return '本机会话仅支持 DSH 自动电脑操作。';
    if (name === 'cua_run_code' && (args?.sandbox_permissions !== undefined || args?.justification !== undefined)) return '本机会话不允许提升沙箱权限。';
  });
  ctx.systemPrompt.section({
    name: 'personal-assistant:local-computer', order: 10300, interpolate: false,
    text: '你是个人助理，当前操作用户的本机，使用 DSH 原生自动电脑操作。只在用户指定的应用内完成当前任务，优先使用辅助功能和后台操作。尊重应用授权，用户拒绝或接管时停止。不要操作云电脑、调用命令行或通过其他应用绕过授权。执行后核实结果，无法核实时如实说明。',
  });
}
