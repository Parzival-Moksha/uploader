// The line check against real TLS on this machine: a virus scanner that reads along, a hotspot that answers in the API's
// name, and signed in at last (network.js; Hacker and Merge Goat, 25 Dec). The certificates are made here, for this run.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import { Network, askApi, askTrusted, lineHolds, probeLine } from './network.js';

const der = (tag, ...parts) => { const b = Buffer.concat(parts); const n = b.length; return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), b]); };
const seq = (...p) => der(0x30, ...p);
const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));
const ECDSA_SHA256 = seq(oid('2a8648ce3d040302'));
/** A certificate for localhost that signs itself. */
function certificate(name) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const who = seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from(name)))));
  const day = (ms) => der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/\D/g, '').slice(2, 14)}Z`));
  const forLocalhost = seq(oid('551d11'), der(0x04, seq(der(0x82, Buffer.from('localhost')))));
  const body = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1, ...crypto.randomBytes(8)])), ECDSA_SHA256, who, seq(day(Date.now() - 864e5), day(Date.now() + 864e5)), who, publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, seq(forLocalhost)));
  const whole = seq(body, ECDSA_SHA256, der(0x03, Buffer.from([0]), crypto.sign('sha256', body, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n` };
}
async function stands(t, made) {
  const server = https.createServer(made, (_req, res) => { res.statusCode = 404; res.end(); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return server.address().port;
}
const scanner = certificate('A virus scanner');
const hotspot = certificate('A hotspot');
const lookup = async () => ({ address: '127.0.0.1' });
/** One look at the "API host" on that port, by a computer that trusts the scanner. The empty page always comes through: hotspots fake it. */
const look = (port, certs = () => [scanner.cert]) => probeLine({ api: () => askApi({ host: 'localhost', port, lookup, trusted: (o) => askTrusted({ ...o, certs }) }), address: async () => true, page: async () => 'up', env: {} });

test('a virus scanner that reads along: up, nobody waits', async (t) => {
  const r = await look(await stands(t, scanner));
  assert.equal(r.state, 'up', r.why);
  assert.match(r.why, /this computer trusts \(DEPTH_ZERO_SELF_SIGNED_CERT\)/);
});

test('a hotspot in the API\'s name: everybody out there waits, though it fakes the empty page; one good look ends it', async (t) => {
  let port = await stands(t, hotspot);
  const net = new Network({ check: () => look(port), recheck: [1, 1], wait: async () => {} });
  assert.equal((await net.checkNow()).online, false);
  assert.equal(net.reason, 'signin');
  assert.deepEqual([{}, { runtime: 'codex' }].map((a) => lineHolds(a, net.reason)), [true, true]);
  port = await stands(t, scanner); // signed in: something this computer trusts answers
  assert.equal((await net.checkNow()).changed, 'up');
  assert.deepEqual([{}, { runtime: 'codex' }].map((a) => lineHolds(a, net.reason)), [false, false]);
});

test('Node cannot say what this computer trusts: the empty page decides', async (t) => {
  const port = await stands(t, hotspot);
  for (const certs of [() => null, () => [], () => { throw new Error('no store'); }]) assert.equal((await look(port, certs)).state, 'up');
});

test('it hangs up at the second question: silent, not a sign-in page', async () => {
  assert.equal(await askTrusted({ host: 'localhost', port: 1, certs: () => [scanner.cert], ms: 3000 }), 'offline');
});
