// Forward plain text from mail or a remote agent through the existing loopback command API.
import { tokenHeaders } from '../src/token.js';

const [agentId, channel, sender] = process.argv.slice(2);
if (!agentId || !sender || !['mail', 'agent'].includes(channel)) {
  console.error('Usage: node send-from-outside.mjs <agent-id> <mail|agent> <sender-id>  (body on stdin)');
  process.exitCode = 1;
} else {
  try {
    const url = new URL('/api/cmd', process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') {
      throw new Error('Use the receiving Oasis loopback engine.');
    }
    const chunks = [];
    let size = 0;
    for await (const input of process.stdin) {
      size += input.length;
      if (size > 1024 * 1024) throw new Error('Plain text exceeds 1 MB.');
      chunks.push(input);
    }
    const message = { cmd: 'sendFromOutside', agentId, channel, sender, text: Buffer.concat(chunks).toString('utf8') };
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...tokenHeaders(process.env, url) },
      body: JSON.stringify(message), signal: AbortSignal.timeout(90_000), redirect: 'error',
    });
    const result = await response.json();
    if (!response.ok || !result.ok || typeof result.data?.held !== 'boolean') throw new Error('The receiving engine did not accept the message.');
    console.log(JSON.stringify({ held: result.data.held, ...(result.data.held ? { id: result.data.id } : {}) }));
  } catch {
    console.error('Outside message intake failed. Keep the original with the forwarder.');
    process.exitCode = 1;
  }
}
