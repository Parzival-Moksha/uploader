import { randomUUID } from 'node:crypto';
import { registerThreadAttachment } from './files.js';
import { resolveOrigin } from './origin.js';

/**
 * shell: me.mjs send, then the same SendUserFile card Claude already plays.
 * native: not an ACP runtime, so Claude keeps SendUserFile.
 * off: say nothing (not owned, or an ACP agent that is remote or kept to its allowed list).
 * acpRuntimes is ACP_RUNTIMES. Every local name in it is included. Codex, Grok and Gemini are the ones proved end to end.
 */
export function threadFileMode(agent, acpRuntimes) {
  if (!agent || agent.kind !== 'owned') return 'off';
  if (!acpRuntimes || !Object.hasOwn(acpRuntimes, agent.runtime)) return 'native';
  return agent.remote || agent.allowedOnly ? 'off' : 'shell';
}

/** The spawn secret selects the only thread and working roots this request can use. */
export function attachThreadFile(file, ctx, agents, { eligible, scratchFolderFor, emit }) {
  const origin = resolveOrigin({ ctx, agents });
  if (origin.kind !== 'agent') throw new Error('attach files from your own Oasis agent');
  const agent = agents.find((a) => a.id === origin.id);
  if (!agent || !eligible(agent)) throw new Error('this agent cannot attach a local thread file');
  const attachment = registerThreadAttachment(file, [agent.cwd, scratchFolderFor(agent.name)]);
  const toolUseId = randomUUID();
  const card = { toolUseId, name: 'SendUserFile', parentToolUseId: null, threadOnly: true };
  emit(agent.id, 'tool.start', { ...card, summary: `Sent ${attachment.name}` });
  emit(agent.id, 'tool.end', { ...card, isError: false, attachments: [attachment] });
  return { ok: true, data: { name: attachment.name } };
}
