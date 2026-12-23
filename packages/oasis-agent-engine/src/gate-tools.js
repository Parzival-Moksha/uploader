// What a world gate (worldproxy.js) knows about the one agent it was made for (the owner, 23 Dec, about Og on a Pi:
// "og needs a proper welcome and every future hermes agent from an ssh connection").
//
//   screenshotOwn(me)              every gated agent: a screenshot that names nobody takes the agent's own avatar.
//   remoteGateTools(me, village)   an agent on another machine: the same, plus say_to_agent, my_card and look_around
//                                  (it has no path of this PC, so no say.mjs and no me.mjs), and screenshot answers
//                                  with a link the Oasis page can open instead of a file of this PC.
//
// The sender of say_to_agent is the gate's agent: no tool takes an argument that says who is asking.

/** The bridge's name for an agent's own body in the village (ViewportScreenshotBridge.tsx). */
export const villageSubject = (id) => `village:${id}`;

// The view modes that look from or at somebody (oasis-tools.ts normalizeScreenshotMode).
const SUBJECT_MODES = new Set([
  'agent', 'phantom', 'agent-avatar-phantom',
  'third-person', 'third_person', 'thirdperson', 'third-person-follow', 'tps',
  'avatar', 'portrait', 'avatar-portrait', 'avatar_portrait', 'avatarpic',
]);
const SUBJECT_KEYS = ['agentType', 'agent', 'actorAgentType'];
const TOP_KEYS = ['defaultAgentType', 'agentType', 'agent', 'actorAgentType'];

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const first = (obj, keys) => keys.map((k) => text(obj?.[k])).find(Boolean) || '';
const isMe = (subject, me) => ['me', 'self', 'myself', text(me.id).toLowerCase(), text(me.name).toLowerCase()].filter(Boolean).includes(subject.toLowerCase());

const modeOf = (e) => (text(e.mode) || text(e.view) || text(e.camera) || text(e.perspective) || (e.agent === true ? 'agent' : '')).toLowerCase();

/** One view (or the arguments of a single-view call) with `me` as its subject, or as it was. */
function ownView(entry, top, me) {
  if (!entry || typeof entry !== 'object') return entry;
  const named = first(entry, SUBJECT_KEYS) || first(top, TOP_KEYS);
  const fixedCamera = entry.position != null || entry.cameraPosition != null;
  const mine = named ? isMe(named, me) : SUBJECT_MODES.has(modeOf(entry)) && !fixedCamera;
  return mine ? { ...entry, agentType: villageSubject(me.id) } : entry;
}

/**
 * The arguments of a screenshot call, with the asking agent's own avatar as the subject where none is named (or it
 * names itself). -> the same object when nothing changes.
 */
export function ownScreenshotArgs(name, args, me) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'screenshot_avatar') {
    const named = first(a, ['subject', ...TOP_KEYS]);
    return !named || isMe(named, me) ? { ...a, subject: villageSubject(me.id) } : a;
  }
  if (name !== 'screenshot_viewport') return args;
  let views = a.views;
  if (typeof views === 'string') { try { views = JSON.parse(views); } catch { views = null; } }
  if (Array.isArray(views)) {
    const next = views.map((v) => ownView(v, a, me));
    return next.some((v, i) => v !== views[i]) ? { ...a, views: next } : args;
  }
  const next = ownView(a, a, me);
  return next === a ? args : next;
}

const askedOwn = (sent) => JSON.stringify(sent ?? {}).includes('"village:');
const NOT_THERE = 'Your own avatar was asked for: it may not stand in the world the Oasis page is showing right now, or no page is open. Mode "current" shows what the owner sees.';

function withNote(result, note) {
  return { ...result, content: [...(Array.isArray(result?.content) ? result.content : []), { type: 'text', text: note }] };
}

/** Every gated agent: screenshots that name nobody are its own; a failure of such a shot says what is missing. */
export function screenshotOwn(me) {
  return {
    adjust: (name, args) => ownScreenshotArgs(name, args, me),
    answer: (name, sent, result) => (result?.isError && askedOwn(sent) ? withNote(result, NOT_THERE) : result),
  };
}

const SHOT_TOOLS = new Set(['screenshot_viewport', 'screenshot_avatar', 'avatarpic_merlin', 'avatarpic_user']);
const SHOT_URL = /^https?:\/\/[^/\s]+(\/merlin\/screenshots\/[A-Za-z0-9._-]+)$/;

/**
 * A screenshot's answer for an agent on another machine: no file of this PC, the picture's address as a path of the
 * Oasis page (it renders in any thread), and the line that shows it.
 */
export function linkedScreenshot(result) {
  const links = [];
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [key, value] of Object.entries(v)) {
      if (key === 'filePath' || key === 'primaryCapturePath') continue;
      const m = typeof value === 'string' ? SHOT_URL.exec(value) : null;
      if (m) { if (!links.includes(m[1])) links.push(m[1]); out[key] = m[1]; } else out[key] = walk(value);
    }
    return out;
  };
  const content = (Array.isArray(result?.content) ? result.content : []).map((block) => {
    if (block?.type !== 'text') return block;
    try { return { ...block, text: JSON.stringify(walk(JSON.parse(block.text)), null, 2) }; } catch { return block; }
  });
  const next = { ...result, content, ...(result?.structuredContent ? { structuredContent: walk(result.structuredContent) } : {}) };
  if (!links.length) return next;
  return withNote(next, `To show a picture to the owner or an agent, put this in your message:\n${links.map((l) => `![what it shows](${l})`).join('\n')}\nNever link a file on your own machine: nobody else can open it.`);
}

const REMOTE_TOOLS = [
  {
    name: 'say_to_agent',
    description: 'Write a message to another agent of the owner\'s village. The Oasis marks it as yours. Not for the owner: what he should read goes in your own reply.',
    inputSchema: { type: 'object', properties: { to: { type: 'string', description: 'The agent\'s name (or a start of it that fits only one).' }, text: { type: 'string', description: 'Your message.' } }, required: ['to', 'text'] },
  },
  {
    name: 'my_card',
    description: 'Your village card: who you are, your role, your place, and how things work for you here.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'look_around',
    description: 'What is around your avatar right now: four pictures from where you stand, one per side (needs the Oasis open in a browser).',
    inputSchema: { type: 'object', properties: {} },
  },
];
const SAY_MAX = 20000;

/** The one agent `to` names: the exact name, else the only name that starts with it (say.mjs does the same). */
export function villageTarget(agents, to, me) {
  const want = text(to).toLowerCase();
  if (!want) throw new Error('say_to_agent needs "to": the agent\'s name');
  const lower = (a) => String(a.name || '').toLowerCase();
  const exact = agents.filter((a) => lower(a) === want);
  const found = exact.length ? exact : agents.filter((a) => lower(a).startsWith(want));
  if (found.length !== 1) throw new Error(found.length ? `"${text(to)}" fits ${found.map((a) => a.name).join(', ')}: give the whole name` : `no agent called "${text(to)}" here (${agents.filter((a) => a.id !== me.id).map((a) => a.name).join(', ')})`);
  if (found[0].id === me.id) throw new Error('that is you');
  return found[0];
}

const said = (line, isError = false) => ({ content: [{ type: 'text', text: line }], ...(isError ? { isError: true } : {}) });

/**
 * The gate of an agent on another machine. village: { agents() -> [{id, name}], send(toId, text), card() -> string,
 * look() -> Promise<[{data, mediaType, label}]> }, all bound to `me` by the caller.
 */
export function remoteGateTools(me, village) {
  const own = screenshotOwn(me);
  const call = {
    async say_to_agent(args) {
      const message = text(args?.text);
      const target = villageTarget(village.agents(), args?.to, me);
      if (!message) throw new Error('say_to_agent needs "text": your message');
      if (message.length > SAY_MAX) throw new Error(`too long: ${message.length} characters, at most ${SAY_MAX}`);
      const sent = await village.send(target.id, message);
      return said(`Sent to ${target.name}.${sent?.redacted ? ` ${sent.redactedLine || 'Secret values were removed before delivery.'}` : ''}`);
    },
    async my_card() {
      const card = village.card();
      return card ? said(card) : said('You have no card yet.', true);
    },
    async look_around() {
      const pictures = await village.look();
      if (!pictures?.length) return said('No picture: the Oasis is not open in a browser right now, or your avatar does not stand in the world it shows.', true);
      return { content: [
        { type: 'text', text: 'What is around you, one picture per side. To show somebody a picture, take screenshot_viewport and link the address it gives.' },
        ...pictures.flatMap((p) => [{ type: 'text', text: `${p.label || 'view'}:` }, { type: 'image', data: p.data, mimeType: p.mediaType }]),
      ] };
    },
  };
  return {
    tools: REMOTE_TOOLS,
    call: async (name, args) => {
      try { return await call[name](args); } catch (e) { return said(e.message, true); }
    },
    adjust: own.adjust,
    answer: (name, sent, result) => own.answer(name, sent, SHOT_TOOLS.has(name) ? linkedScreenshot(result) : result),
  };
}
