# AgentKit 个人助理

`@kingsoftcloud/agentkit-personal-assistant` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的个人助理插件。可以与云端 Bot 对话、操作专属云电脑，也可以在本机独立会话中使用 DSH 原生 Computer Use。

## 操作本机

在 macOS 或 Windows 的本机 DSH 中启用「自动电脑操作」，配置可用模型。打开「个人助理 → 对话 → 操作本机」，指定目标应用和任务，按 DSH 提示确认应用权限。首次使用时可能还需要在系统设置中授权。可在输入栏停止任务，或在 DSH 插件设置中管理应用权限。

本机会话使用本机 DSH 选定的模型，无需开通云电脑。应用内容可能随工具结果发送给该模型。选择「返回个人助理」切回云端面板，同一面板内再次打开可继续本机会话。云端 Bot、定时任务和目录授权都不能直接调用本机 Computer Use。云电脑仍由云端运行时通过 Broker 操作，连接失败不会转到本机。

## 能力

- 多逻辑 Bot：同一个实例内的 Bot 共用实例模型，各自拥有系统提示、工具范围和会话。
- 会话与记忆、日程与自动化任务
- 云电脑工具入口：截图、键鼠输入、浏览器导航、剪贴板（仅快捷键路径）
- 桌面接管使用**短期一次性 permit**（`scope=desktop`、可读/可控两种模式、单次 jti、最长 60 秒），不使用长期凭证
- 本机目录授权：在 Studio 桌面端用系统选择器添加文件夹，逐个设置只读或读写。经授权的目录可列出文件、读取文本；开启读写后可新建和修改 UTF-8 文本。旧授权保持只读，授权可随时撤销。
- 云端运行时升级：从环境发布目录选择版本，保留现有实例和数据，等待新进程就绪后确认

## 云电脑连续操作

在云端 Bot 对话中，说明要操作的窗口、任务和完成标志。对已确定顺序的操作，模型可以在一次 `cloud_computer` 调用中发送 `action: "batch"`。例如，在已聚焦的表单中填写两栏后读取窗口标题。

```json
{
  "action": "batch",
  "steps": [
    { "action": "type", "text": "Lin" },
    { "action": "key", "key": "Tab" },
    { "action": "type", "text": "B206" },
    { "action": "windows" }
  ]
}
```

每次最多 16 步、32 个底层输入事件、16 KiB 输入文本。可把 `focus` 放在开头，`windows` 或 `screenshot` 放在末尾。启动应用仍单独调用 `launch`，确认窗口就绪后再输入。需要看结果才能决定的动作应分次执行。

同一批次共用一次工具授权和一份电脑租约。连续键鼠输入通过一次 `desktop.input` 发往云电脑，聚焦和观察单独请求。用户接管、任务取消或执行出错后停止后续输入。已经发生的操作不会回滚，请先检查桌面再决定下一步。

这项能力需要更新个人助理云端运行时。使用原有 Linux 云电脑 Broker 接口，无需更换云电脑镜像或在云端安装本机 CUA 驱动。

## 安装

```sh
npm i @kingsoftcloud/agentkit-personal-assistant
```

插件随 DSH profile 安装；发布包已包含客户端产物和 PA 自己的运行依赖。需要 DSH 0.3.0-rc.2 Host，Node.js 24.x（从 24.22.3 起）或 26.13.1 及以上版本。云端镜像升级和本机目录读取需要环境支持相应控制面与运行时；只更新本机插件不会替换云端镜像。

云端运行时启动时使用推理网关的地址和凭据读取 `/models`，只加载同时支持文字输入、文字输出且提供 token 限额的模型。设置页从当前运行时读取这些模型及上下文大小。若已选模型退出目录，设置仍会显示原选择，用户可改选后继续对话。新建云端个人助理默认使用 `deepseek-v4.1-flash-1214`，部署方可通过 `AGENTKIT_PERSONAL_ASSISTANT_MODEL` 覆盖。升级不会更改已有助理选用的模型。修改模型并保存后，云端滚动应用，已有对话在下一次发送时使用新模型。

已有 DSH 的机器可在离线环境使用发布 tarball 和 SHA256 清单，通过 `scripts/install-local.mjs --profile <绝对路径> --manifest <清单> --apply` 安装，随后重启该 Host。省略 `--apply` 可先检查包和目标 profile。独立工作区的云电脑使用 DSH 原生全局右栏，需要包含该右栏支持的 Studio 或配套侧栏包。写入还需要支持该能力的云端运行时；旧运行时继续支持原有的只读授权。

写入仅包含新建和修改，单文件最大 64 KiB。修改前先读取版本；已经被其他操作修改的文件需要重新读取。撤销会阻止后续访问，已经落盘的改动保留。权限只针对选定目录，不会同时授予命令执行或桌面操作。

## 运行架构

插件本身只包含宿主侧入口、面板客户端与云电脑工具协议；云电脑中的桌面进程由配套服务提供。一个云上子用户对应一台个人助理 Pod（`agent-runtime` + `personal-assistant-computer`），插件通过受鉴权的 broker 通道和一次性桌面 permit 访问它，仓库与 Pod 内都不保存长期云凭证。

## 开发

```sh
npm ci
npm run build:client
npm test
npm pack
```

## 安全

见 [SECURITY.md](SECURITY.md)。本仓库不包含任何云凭证；敏感配置全部通过环境变量注入。

## 许可证

Apache-2.0，见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
