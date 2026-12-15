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
