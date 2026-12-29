// What Pi 1.8 writes into the bearer header (resolve-config-value.js): a bare string is the key itself.
// $NAME and ${NAME} expand from the environment. A leading ! runs a command. The value of OASIS_MODEL_KEY
// is never written into models.json. An unkeyed endpoint (Ollama) gets none.

import { parseContextInt } from './pi-context.js';

/** The apiKey field. A keyed endpoint names $OASIS_MODEL_KEY so Pi expands the process environment. */
export function piApiKey(keyed) {
  return keyed ? '$OASIS_MODEL_KEY' : 'none';
}

/** One oasis provider entry for models.json. m is { base, api, id, keyed, contextWindow?, maxTokens? }. keyed is a flag, not the key. */
export function piProvider(m) {
  const cw = parseContextInt(m.contextWindow);
  const mt = parseContextInt(m.maxTokens);
  const model = {
    id: m.id,
    ...(cw ? { contextWindow: cw } : {}),
    ...(mt ? { maxTokens: cw ? Math.min(mt, Math.floor(cw / 2)) : mt } : {}),
  };
  return {
    baseUrl: m.base,
    api: m.api,
    apiKey: piApiKey(m.keyed),
    ...(m.keyed ? { authHeader: true } : {}),
    compat: { supportsDeveloperRole: false },
    models: [model],
  };
}

/**
 * Thinking levels. Pi sends one only for a model marked `reasoning`, and for such a model some services get a line even
 * with no level picked. So the plain entry ('oasis') stays as it is, and the same model stands a second time under
 * 'oasis-thinking': an agent is moved onto it when it has a level, and back when that is taken away.
 * m.template: a llama-server, which hands the level to the model's own chat template (chat_template_kwargs; shown on Muse
 * Glimmer, Hacker, 26 Dec). Every other address gets what Pi picks for it (reasoning_effort, OpenRouter's reasoning, ...).
 */
export const THINKING_PROVIDER = 'oasis-thinking';
export function piThinkingLevels(m) {
  return m?.template ? ['low', 'medium', 'high', 'xhigh'] : ['low', 'medium', 'high'];
}

export function piThinkingProvider(m) {
  const plain = piProvider(m);
  const template = m.template && m.api === 'openai-completions';
  return {
    ...plain,
    compat: { ...plain.compat, ...(template ? { thinkingFormat: 'chat-template', chatTemplateKwargs: { reasoning_effort: { $var: 'thinking.effort' } } } : {}) },
    models: plain.models.map((model) => ({ ...model, reasoning: true, thinkingLevelMap: { off: null, minimal: null, ...(m.template ? { xhigh: 'xhigh' } : {}) } })),
  };
}

/** What a session offers, in the Agent Client Protocol's own form (as Grok's: a select of category thought_level). */
export function piThinkingOption(m, level = null) {
  return { id: 'thinking', name: 'Thinking', category: 'thought_level', type: 'select', currentValue: level || 'default', options: ['default', ...piThinkingLevels(m)].map((value) => ({ value, name: value })) };
}
