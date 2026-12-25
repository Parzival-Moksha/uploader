// One command as the owner's page sends it: over a socket with the page's Origin (index.js oasisPage). For smokes whose
// own socket is a plain local program, which may not change an agent's wake-ups (schedule.js wakeSetterRefusal).
// Test engines only.
import WebSocket from 'ws';

export async function asPage(port, cmd, args = {}) {
  if (Number(port) === 4530) throw new Error('never on the real engine port');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { origin: 'http://127.0.0.1:4516' } });
  try {
    const reply = await new Promise((resolve, reject) => {
      ws.on('error', reject);
      ws.on('close', () => reject(new Error('the engine closed the socket')));
      ws.on('message', (raw) => {
        const m = JSON.parse(String(raw));
        if (m.type === 'hello') ws.send(JSON.stringify({ id: 1, cmd, ...args }));
        if (m.type === 'reply' && m.id === 1) resolve(m);
      });
    });
    if (!reply.ok) throw new Error(reply.error);
    return reply.data && typeof reply.data === 'object' && 'data' in reply.data ? reply.data.data : reply.data;
  } finally {
    ws.close();
  }
}
