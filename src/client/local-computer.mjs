// Keep the native composer, app consent, stop button and tool output together.
export function LocalConversation({ renderFactorySlot, useSession, onWorkspaceSelected }) {
  const blank = useSession(value => value.blank && !value.running && !value.promptAttempted);
  return renderFactorySlot('conversation.content', {
    variant: 'embedded', phase: blank ? 'hero' : 'active', hero: blank,
    headline: '想让我在这台电脑上做什么？', onWorkspaceSelected,
  }, { slots: { views: LocalChat } });
}

function LocalChat({ renderSlot }) {
  return renderSlot('conversation.session', { view: 'chat' });
}

export function useLocalComputer(React, getSessions, SessionProvider, renderSlot) {
  const [session, setSession] = React.useState(null);
  const [opening, setOpening] = React.useState(false);
  const [failure, setFailure] = React.useState('');
  const previousId = React.useRef();
  const pending = React.useRef();
  const active = React.useRef();
  React.useEffect(() => () => {
    pending.current?.abort();
    active.current?.abort();
  }, []);

  if (!getSessions || !SessionProvider || !renderSlot) return null;

  async function open(workspaceId, adopt) {
    pending.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setOpening(true);
    setFailure('');
    try {
      const sessions = getSessions();
      const id = !adopt && previousId.current
        ? previousId.current
        : await sessions.create({ agentPreset: 'pa-local-computer', workspaceId });
      if (signal.aborted) return;
      const reference = sessions.retain(id, { source: 'personalAssistant', facets: { conversation: true }, signal });
      signal.addEventListener('abort', () => reference.release(), { once: true });
      await reference.ready;
      if (signal.aborted) return;
      // DSH moves the draft synchronously while both Sessions are still retained.
      adopt?.(id);
      active.current?.abort();
      active.current = controller;
      previousId.current = id;
      setSession(reference);
    } catch (error) {
      if (signal.aborted) return;
      controller.abort();
      if (adopt) {
        setFailure('未能切换工作区，已保留原会话。');
        throw error;
      }
      previousId.current = undefined;
      setFailure(String(error?.message).includes('agent-preset/not-found')
        ? '请在 Mac 或 Windows 的 DSH「插件」中启用「自动电脑操作」，再重试。'
        : '无法开启本机会话，请检查本机 DSH 连接后重试。');
    } finally {
      if (pending.current === controller) {
        pending.current = undefined;
        setOpening(false);
      }
    }
  }
  return {
    opening, failure,
    openLocal: () => open(),
    closeLocal() {
      pending.current?.abort();
      active.current?.abort();
      setSession(null);
      setFailure('');
    },
    conversation: session && React.createElement(SessionProvider, { session },
      renderSlot('pa.local.conversation', { onWorkspaceSelected: open })),
  };
}
