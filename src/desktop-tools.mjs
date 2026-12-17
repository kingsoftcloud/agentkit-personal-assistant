import { setTimeout as sleep } from 'node:timers/promises';

// 模型只通过 Broker 操作与用户看到的同一桌面；没有本机 shell 或第二个浏览器。
const inputs = ['click', 'double_click', 'right_click', 'type', 'key', 'scroll', 'drag'];
const field = (value, name, max = 16384) => {
  if (typeof value !== 'string' || !value.length || /[\u0000\r\n]/u.test(value) || Buffer.byteLength(value) > max) throw new TypeError(`${name} is invalid`);
  return value;
};
const point = (args, x = 'x', y = 'y') => {
  if (!Number.isInteger(args[x]) || args[x] < 0 || args[x] >= 1280 || !Number.isInteger(args[y]) || args[y] < 0 || args[y] >= 800) throw new TypeError('coordinates must be desktop pixels within 1280x800');
  return { x: args[x], y: args[y] };
};
const maxSteps = 16;
// xdotool may silently ignore a lowercase keysym (e.g. tab or enter).
const namedKeys = new Map(['Tab', 'Enter', 'Return', 'Escape', 'Esc', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Ctrl', 'Control', 'Alt', 'Shift', 'Meta'].map(key => [key.toLowerCase(), key]));
const applications = ['browser', 'terminal', 'files'];
const stepActions = [...inputs, 'focus', 'windows', 'screenshot'];
const fields = {
  x: { type: 'integer' }, y: { type: 'integer' }, toX: { type: 'integer' }, toY: { type: 'integer' },
  text: { type: 'string' }, key: { type: 'string' }, deltaY: { type: 'integer', minimum: -20, maximum: 20 },
  windowId: { type: 'string' },
};

function inputEvents(args) {
  if (args.action === 'type') return [{ type: 'text', text: field(args.text, 'text') }];
  if (args.action === 'key') {
    const parts = field(args.key, 'key', 64).split('+');
    if (args.key !== ' ' && parts.some(part => !/^[A-Za-z0-9_:-]+$/u.test(part))) throw new TypeError('invalid key combination');
    const key = parts.map(part => namedKeys.get(part.toLowerCase()) ?? part).join('+');
    return [{ type: 'key', key, action: 'tap' }];
  }
  const start = point(args), events = [{ type: 'pointermove', ...start }];
  if (args.action === 'scroll') {
    if (!Number.isInteger(args.deltaY) || args.deltaY < -20 || args.deltaY > 20) throw new TypeError('invalid scroll delta');
    events.push({ type: 'wheel', deltaY: args.deltaY });
  } else if (args.action === 'drag') {
    events.push({ type: 'button', button: 1, action: 'down', ...start }, { type: 'pointermove', ...point(args, 'toX', 'toY') }, { type: 'button', button: 1, action: 'up' });
  } else if (args.action === 'double_click') {
    events.push({ type: 'button', button: 1, action: 'double', ...start });
  } else {
    const button = args.action === 'right_click' ? 3 : 1;
    events.push({ type: 'button', button, action: 'down', ...start }, { type: 'button', button, action: 'up' });
  }
  return events;
}

// Validate every step before acquiring control. No raw events, scripts or nested batches.
function plan(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps) throw new TypeError(`batch requires 1–${maxSteps} steps`);
  const events = [];
  let windowId, observe, bytes = 0;
  for (const [index, step] of steps.entries()) {
    if (!stepActions.includes(step?.action) || Object.keys(step).some(key => key !== 'action' && !Object.hasOwn(fields, key))) throw new TypeError(`invalid desktop step ${index + 1}`);
    if (step.action === 'focus') {
      if (index !== 0 || !/^0x[0-9a-f]{1,16}$/iu.test(field(step.windowId, 'windowId', 32))) throw new TypeError('focus requires a window ID and must be first');
      windowId = step.windowId;
    } else if (step.action === 'windows' || step.action === 'screenshot') {
      if (index !== steps.length - 1) throw new TypeError('observe only as the last step');
      observe = step.action;
    } else {
      events.push(...inputEvents(step));
      if (events.length > 32) throw new TypeError('batch exceeds 32 desktop input events');
      if (step.action === 'type') bytes += Buffer.byteLength(step.text);
      if (bytes > 16384) throw new TypeError('batch text exceeds 16 KiB');
    }
  }
  return { windowId, events, observe };
}

async function imageStore(agent, execution) {
  const attachments = agent?.ctx?.get?.('attachments'), llm = agent?.ctx?.get?.('llm');
  const route = execution.agent?.session?.requestHeader?.()?.config;
  const info = await llm?.resolveModelInfo(route?.provider ?? agent?.options?.provider, route?.model ?? agent?.options?.model, execution.signal);
  if (!info?.inputModalities?.includes('image')) throw new Error('当前云端模型不支持图片输入，请使用 windows、页面 snapshot 或切换视觉模型。');
  if (!attachments?.saveImage) throw new Error('云端图片附件服务尚未就绪');
  return attachments;
}

export function createDesktopTool({ withLease, agent } = {}) {
  return {
    name: 'cloud_computer',
    description: `Operate the shared cloud desktop (1280x800). For known sequential actions use ONE action=batch with 1–${maxSteps} ordered steps (max 32 input events and 16 KiB of text). Optional focus first, then clicks, drags, scrolling, typing or key taps. Include windows or screenshot as the LAST step when verification is needed. Use launch separately. Do not parallelize dependent inputs. Stop for decisions or confirmation. A failed batch may have partially executed: inspect before retrying. Human takeover stops the batch. Screenshot requires image input.`,
    parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
      action: { type: 'string', enum: [...stepActions, 'launch', 'batch'] }, ...fields,
      application: { type: 'string', enum: applications },
      steps: { type: 'array', minItems: 1, maxItems: maxSteps, items: {
        type: 'object', additionalProperties: false, required: ['action'],
        properties: { action: { type: 'string', enum: stepActions }, ...fields },
      } },
    } },
    output: { schema: { type: 'object', required: ['result'], properties: {
      result: { type: 'string' }, image: { type: 'object', required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'], properties: {
        attachmentId: { type: 'string' }, mediaType: { type: 'string' }, bytes: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, name: { type: 'string' },
      } },
    } }, render: (_args, value) => [{ type: 'text', text: value.result }, ...(value.image ? [{ type: 'image', attachment: value.image }] : [])] },
    async execute(args, execution = {}) {
      if (args.action !== 'batch' && args.steps !== undefined) throw new TypeError('steps require action=batch');
      if (args.action === 'launch') {
        if (!applications.includes(args.application)) throw new TypeError('unsupported application');
        const opened = await withLease(execution, send => send('desktop.launch', { application: args.application }));
        return { result: JSON.stringify(opened) };
      }
      const batch = args.action === 'batch';
      if (batch && Object.keys(args).some(key => key !== 'action' && key !== 'steps')) throw new TypeError('batch accepts only steps');
      const { windowId, events, observe } = plan(batch ? args.steps : [args]);
      const attachments = observe === 'screenshot' ? await imageStore(agent, execution) : null;
      return withLease(execution, async send => {
        let result;
        if (windowId) result = await send('desktop.focus', { windowId });
        if (events.length) result = await send('desktop.input', { events });
        // X11 acknowledges input before applications publish the new title or frame.
        // Only an observation in the same call needs this short settling interval.
        if (observe && (events.length || windowId)) await sleep(300, undefined, { signal: execution.signal });
        if (observe === 'windows') result = await send('desktop.windows');
        if (attachments) {
          const { image } = await send('desktop.capture');
          const data = Buffer.from(image.data, 'base64');
          if (data.length > 307200 || data.length !== image.bytes || image.mediaType !== 'image/jpeg') throw new Error('invalid desktop image');
          const ref = await attachments.saveImage({ data, mediaType: image.mediaType, name: 'cloud-desktop.jpg' });
          return { result: `共享云桌面：${image.width}x${image.height}，坐标与截图一致。`, image: ref };
        }
        return { result: JSON.stringify(batch ? { ...result, completedSteps: args.steps.length } : result) };
      });
    },
  };
}
