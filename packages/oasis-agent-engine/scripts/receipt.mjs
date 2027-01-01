#!/usr/bin/env node
// The receipts and the books of this Oasis, for any agent (the owner, 1 Jan 2027). What you write down prints on the
// owner's screen at once. Everything stays on this PC.
//
//   node receipt.mjs --shop "Corner Market" --amount 12.90 [--date 2027-01-31] [--vat 2.15 | --vat 20%] [--category Groceries]
//                    [--picture <photo.jpg|png|webp>] [--note "..."] [--in]        --in: money that came in
//   node receipt.mjs --list [2027-01]                                 what is in the book (all of it, or one month)
//   node receipt.mjs --fix <id> [--amount ..] [--picture ..] ...      corrects only what you give
//   node receipt.mjs --remove <id>      node receipt.mjs --bring-back <id>
//
// --amount is the total with VAT, as on the receipt. Leave --vat out when the receipt does not say. The date is the one on
// the receipt; without it, today. The same shop, day and amount twice is refused; a real second one: --again.
// Read the receipt's picture yourself first and give the numbers you read. Never guess one: ask, or say so in --note.
// Exit 0: done, one line says what. Exit 1: nothing was written, one line says why.
import fs from 'node:fs';
import path from 'node:path';
import { agentHeaders } from '../src/token.js';
import { leftover, leftoverLine } from '../src/cli-options.js';

const args = process.argv.slice(2);
const has = (name) => { const i = args.indexOf(name); if (i === -1) return false; args.splice(i, 1); return true; };
const flag = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  args.splice(i, 2);
  return value;
};
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
function localOrigin(raw, label) {
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${label} is not a valid local address (receipts stay on this PC)`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${label} must use http or https on this PC`);
  if (url.username || url.password || url.search || url.hash) throw new Error(`${label} must be a plain local address on this PC`);
  const host = url.hostname.toLowerCase();
  if (!LOCAL_HOSTS.has(host)) throw new Error(`${label} points outside this PC (${host}); receipts stay on this PC`);
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}
const defaultPort = Number(process.env.OASIS_WEB_PORT);
const rawPage = process.env.OASIS_PAGE_URL || `http://127.0.0.1:${Number.isInteger(defaultPort) && defaultPort >= 1 && defaultPort <= 65535 ? defaultPort : 4516}`;
const MAX = 8 * 1024 * 1024;
const TYPES = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' };
let page = '';

async function ask(where, method = 'GET', body) {
  let r;
  try { r = await fetch(`${page}/api/books${where}`, { method, redirect: 'manual', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }); } catch { throw new Error(`the Oasis page does not answer at ${page}`); }
  if (r.status >= 300 && r.status < 400) throw new Error('the Oasis page tried to redirect the request; receipts stay on this PC');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${String(j.error || `the page answered ${r.status}`).replace('"again": true', '--again')}${j.same ? ` It is ${j.same.id}.` : ''}`);
  return j;
}
function pictureOf(file) {
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw new Error('--picture is a .jpg, .png or .webp (for a PDF, save its page as a picture first)');
  let bytes;
  try { bytes = fs.readFileSync(file); } catch { throw new Error(`no picture at ${file}`); }
  if (bytes.length > MAX) throw new Error('the picture is larger than 8 MB');
  return `data:image/${type};base64,${bytes.toString('base64')}`;
}
/** The agent's name for "written down by"; the engine being away never stops a receipt. */
async function myName() {
  const me = process.env.OASIS_AGENT_ID;
  if (!me) return undefined;
  try {
    const engine = localOrigin(process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530', 'OASIS_ENGINE_URL');
    const r = await fetch(`${engine}/api/cmd`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: '{"cmd":"listAgents"}', signal: AbortSignal.timeout(2000) });
    if (r.status >= 300 && r.status < 400) return undefined;
    const j = await r.json(), list = j.data?.agents ?? j.data ?? j.agents ?? [];
    return list.find((a) => a.id === me)?.name;
  } catch { return undefined; }
}
const money = (cents, currency) => `${(cents / 100).toFixed(2)} ${currency}`;
const said = (e, currency) => `${e.id}  ${e.date}  ${e.kind === 'in' ? 'in ' : 'out'}  ${money(e.cents, currency)}${e.vatCents === null ? '' : ` (VAT ${money(e.vatCents, currency)})`}  ${e.shop}, ${e.category}${e.picture ? ', with picture' : ''}${e.note ? `: ${e.note}` : ''}`;

try {
  if (!args.length || has('--help') || has('-h')) {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    process.exit(0);
  }
  page = localOrigin(rawPage, 'OASIS_PAGE_URL');
  const remove = flag('--remove'), back = flag('--bring-back'), fix = flag('--fix'), list = has('--list');
  if (list) {
    const extra = leftover(args, 1);
    if (extra !== null || (args[0] && !/^\d{4}(-\d{2}){0,2}$/.test(args[0]))) throw new Error(extra !== null ? leftoverLine('receipt.mjs', extra) : '--list takes a month as 2027-01');
    const book = await ask('');
    const rows = book.entries.filter((e) => !args[0] || e.date.startsWith(args[0])).sort((a, b) => (a.date < b.date ? -1 : 1));
    const sum = (kind) => rows.reduce((n, e) => (e.kind === kind ? n + e.cents : n), 0);
    for (const e of rows) console.log(said(e, book.currency));
    console.log(`${rows.length} in the book${args[0] ? ` for ${args[0]}` : ''}. In ${money(sum('in'), book.currency)}, out ${money(sum('out'), book.currency)}.`);
  } else {
    const picture = flag('--picture');
    const body = { shop: flag('--shop'), amount: flag('--amount'), date: flag('--date'), vat: flag('--vat'), category: flag('--category'), note: flag('--note'), currency: flag('--currency'), by: flag('--by'), ...(has('--in') ? { kind: 'in' } : has('--out') ? { kind: 'out' } : {}), ...(has('--again') ? { again: true } : {}) };
    const extra = leftover(args, 0);
    if (extra !== null) throw new Error(leftoverLine('receipt.mjs', extra));
    if (picture) body.picture = pictureOf(picture);
    const id = remove ?? back ?? fix;
    if (id !== undefined && !/^r-[a-z0-9-]+$/.test(id)) throw new Error(`"${id}" is not a receipt's id (see --list)`);
    if (id === undefined) body.by ??= await myName();
    const answer = id === undefined ? await ask('', 'POST', body) : await ask(`/${id}`, 'PATCH', remove ? { removed: true } : back ? { removed: false } : body);
    const { currency } = await ask('');
    console.log(`${remove ? 'Removed' : back ? 'Back in the book' : fix ? 'Corrected' : 'In the book'}: ${said(answer.entry, currency)}`);
  }
} catch (error) {
  console.error(`receipt.mjs: ${error.message}`);
  process.exitCode = 1;
}
