// Client helper for Cyberdeck's Server-Sent-Events AI streaming endpoint.
// Tokens are rendered as they arrive instead of waiting for the whole answer.

export interface StreamHandlers {
  onDelta: (text: string) => void;
  signal?: AbortSignal;
}

export interface StreamResult {
  text: string;
  usage?: Record<string, number>;
}

export async function streamChat(
  path: string,
  body: Record<string, unknown>,
  handlers: StreamHandlers
): Promise<StreamResult> {
  const { apiFetch } = await import('./api');
  const resp = await apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal: handlers.signal,
  });
  if (!resp.ok || !resp.body) {
    let message = `Request failed (HTTP ${resp.status}).`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      /* keep default */
    }
    throw new Error(message);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let usage: Record<string, number> | undefined;
  const handleEvent = (raw: string): void => {
    const dataLines = raw
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) return;
    try {
      const payload = JSON.parse(dataLines.join('\n')) as { delta?: string; done?: boolean; error?: string; usage?: Record<string, number> };
      if (payload.error) throw new Error(payload.error);
      if (typeof payload.delta === 'string') {
        text += payload.delta;
        handlers.onDelta(payload.delta);
      }
      if (payload.usage) usage = payload.usage;
    } catch (err) {
      if (err instanceof SyntaxError) return; // partial/keep-alive frame
      throw err;
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf('\n\n');
    while (sep !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (frame.trim()) handleEvent(frame);
      sep = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) handleEvent(buffer);
  return { text, usage };
}
