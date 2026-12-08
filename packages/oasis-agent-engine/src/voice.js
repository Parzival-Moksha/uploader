// Voice: a voiced agent ends each reply with one line `<spoken>…</spoken>`, a short version written to be
// heard. The Oasis page hides the tag in the thread and has the agent's avatar say it out loud with an
// ElevenLabs voice (src/lib/village/village-spoken.ts, /api/village/speak). Roster `speak`, on by default
// for Anorak only: every spoken line costs ElevenLabs credits.
//
// How the agent is told: a short note rides with each message from the owner, the way the eyes picture's
// caption does. Not --append-system-prompt: Claude Code records a conversation's system prompt on its first
// request and resends that record on every later request and resume (--system-prompt-snapshot, on by
// default in 2.1.318), so a prompt appended at a later launch never reaches a session that already exists,
// and every village agent is a resumed session. A note in the message works at once, needs no restart of
// the agent's process, and stops the moment the switch goes off.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The voices an agent can have: the same list the page offers in an agent's settings menu
 * (src/lib/village/village-voices.json: [{key, id, name, sound}]). An agent can pick its own with
 * scripts/voice.mjs (the `chooseVoice` command); the owner's pick in the settings menu wins over it.
 */
const VOICES_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'src', 'lib', 'village', 'village-voices.json');
let voices = null;
export function listVoices() {
  if (!voices) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VOICES_FILE, 'utf8'));
      voices = Array.isArray(parsed) ? parsed.filter((v) => v && typeof v.key === 'string').map((v) => ({ key: v.key, name: String(v.name || v.key), sound: String(v.sound || '') })) : [];
    } catch {
      voices = [];
    }
  }
  return voices;
}
export function isVoiceKey(key) {
  return typeof key === 'string' && listVoices().some((v) => v.key === key);
}

/** Every agent makes a spoken line by default (any name matches); the owner switches it per agent (session panel). */
export const VOICE_DEFAULT = /^/;

/** Said next to the owner's message. Kept out of the thread (normalize.js strips it). No `]` inside. */
export const VOICE_NOTE = '[Oasis voice: the owner hears your reply. End it with one line <spoken>…</spoken>: at most about 40 words, written to be heard (plain words; no markdown, code, paths or lists), in the language of your reply. Your avatar says that line out loud; the rest of the reply stays text.]';

/** Said once to a voiced agent that has not picked a voice: how to pick one. `script`: the path of scripts/voice.mjs. No `]` inside. */
export function voicePickNote(script) {
  return `[Oasis voice: you may pick your own voice, once, to fit your character. In a shell: node "${script}" list, then node "${script}" set <key>. Until then you speak with a voice dealt at random; the owner can still change it.]`;
}

/** Said once with the first message after the switch went off: the agent has the habit by then. */
export const VOICE_OFF_NOTE = '[Oasis voice: off now. No <spoken> line at the end of your replies any more.]';

/**
 * On a turn that is not the owner's (another agent, a script, the schedule; Anorak 3 Dec 11:28): village talk is not
 * read to him and folds in his thread. Only when he must hear something from it does the agent mark the reply. No `]`.
 */
export const VOICE_VILLAGE_NOTE = '[Oasis voice: this message is not from the owner, so your reply is not for him: it folds between agents and is never read to him. Answer the agent who wrote with say.mjs. Write no <spoken> line. If something here concerns him (a failure, something ready for his press), write that text short and put <for-owner/> anywhere in it: that whole text then shows in his thread.]';

/**
 * The same note for a message that is not an agent to answer, or for an agent that cannot run say.mjs (Tyler, 6 Dec: after
 * the Studio job's DONE the gate's Tyler, on an allowed list without a shell, reached for say.mjs, was refused and its
 * turn stopped). A job, a script, a schedule or a named sender has no one to write back to. No `]`.
 */
export const VOICE_JOB_NOTE = '[Oasis voice: this message is not from the owner and is not an agent to answer (a job, a script or a sender outside the village): your reply is not for him: it folds and is never read to him. Do what it asks; there is no one to write back to. Write no <spoken> line. If something here concerns him (a failure, something ready for his press), write that text short and put <for-owner/> anywhere in it: that whole text then shows in his thread.]';

/** The note for a turn not from the owner: answer with say.mjs only when an agent wrote and this agent may run it. */
export function villageNoteFor(from, canSay) {
  return from?.kind === 'agent' && canSay ? VOICE_VILLAGE_NOTE : VOICE_JOB_NOTE;
}

/** A text block that is one of the engine's own notes (eyes caption, voice note, who-you-are note): for the model, not for the thread. */
export const ENGINE_NOTE = /^\[Oasis (eyes|voice|you|schedule|account|process|memory): [^\]]*\]$/;

/** A reply without its spoken line, for places that only show text (Telegram). */
export function stripSpoken(text) {
  if (typeof text !== 'string' || !/<spoken>/i.test(text)) return text;
  return text
    .replace(/<spoken>[\s\S]*?<\/spoken>/gi, '')
    .replace(/<spoken>[\s\S]*$/i, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}
