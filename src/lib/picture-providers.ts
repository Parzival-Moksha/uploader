// ░▒▓ WHO MAKES THE PICTURE, AND WHO PAYS FOR IT ▓▒░
// The owner (14 Dec 2026): Text to Pic gets two menus, Provider and Model, "so every user always knows whether they
// are spending OpenRouter money or their own subscription", and a fresh Oasis shows whatever the person actually has.
// One list for every picture panel (the Text to Pic spell, the Wizard console's Imagine tab) and the route
// (/api/imagine): which provider a model belongs to, what each provider costs, and which pick a panel shows when its
// first choice is not available here. Pure: no fs, no fetch. What is available is the route's answer
// (src/lib/picture-plan.ts, GET /api/imagine).

export type PictureProviderKey = 'antigravity' | 'chatgpt-plan' | 'openrouter'

export interface PictureProviderDef {
  key: PictureProviderKey
  label: string
  /** Who pays, in one line a player understands. */
  pays: string
  free: boolean
}

export const PICTURE_PROVIDERS: readonly PictureProviderDef[] = [
  { key: 'antigravity', label: 'Antigravity (Gemini Ultra)', pays: 'Free per picture: your own Google subscription, through Antigravity on this computer', free: true },
  { key: 'chatgpt-plan', label: 'ChatGPT plan', pays: 'Free per picture: your own ChatGPT plan, through Codex on this computer', free: true },
  { key: 'openrouter', label: 'OpenRouter', pays: 'Paid per picture from the OpenRouter key (a few cents each)', free: false },
]

export const ANTIGRAVITY_MODEL_KEY = 'antigravity-nano-banana-3'
export const PLAN_MODEL_KEY = 'chatgpt-plan'
export const OPENROUTER_DEFAULT_KEY = 'nano-banana-2'
/** The old key older clients and the agents' tools still send: "whatever this request's default is". */
export const LEGACY_DEFAULT_KEY = 'gemini-flash'

export interface PictureModelDef {
  key: string
  provider: PictureProviderKey
  label: string
  desc: string
}

export const PICTURE_MODELS: readonly PictureModelDef[] = [
  // Antigravity's built-in image-generator subagent runs Gemini's gemini-nano-banana-3 (agy chooses; it cannot be picked).
  { key: ANTIGRAVITY_MODEL_KEY, provider: 'antigravity', label: 'Nano Banana 3', desc: "Google, through Antigravity's own image generator" },
  // Codex's image tool runs GPT Image 2 (OpenAI chooses; src/lib/codex-image.ts).
  { key: PLAN_MODEL_KEY, provider: 'chatgpt-plan', label: 'GPT Image 2', desc: "OpenAI, through Codex's own image tool" },
  { key: 'nano-banana-2', provider: 'openrouter', label: 'Nano Banana 2', desc: 'Google' },
  { key: 'google/gemini-nano-banana-3', provider: 'openrouter', label: 'Nano Banana 3', desc: 'Google' },
  { key: 'nano-banana-pro', provider: 'openrouter', label: 'Nano Banana Pro', desc: 'Google, premium' },
  { key: 'gpt-image-2', provider: 'openrouter', label: 'GPT Image 2', desc: 'OpenAI, premium' },
  { key: 'gpt-image-2.6', provider: 'openrouter', label: 'GPT Image 2.6 Flare', desc: 'OpenAI' },
  { key: 'openai/gpt-image-2.5-sunburst', provider: 'openrouter', label: 'GPT Image 2.5 Sunburst', desc: 'OpenAI' },
  { key: 'seedream', provider: 'openrouter', label: 'Seedream 4.5', desc: 'ByteDance, high quality' },
  { key: 'riverflow', provider: 'openrouter', label: 'Riverflow v2', desc: 'Sourceful, fast diffusion' },
  { key: 'flux-klein', provider: 'openrouter', label: 'FLUX Klein', desc: 'Black Forest Labs, 4B parameters' },
]

export interface ProviderAvailability {
  key: PictureProviderKey
  available: boolean
  /** Why not, in one line, when it is not. */
  reason?: string
}

export function pictureProvider(key: string | null | undefined): PictureProviderDef | null {
  return PICTURE_PROVIDERS.find(p => p.key === key) ?? null
}

export function pictureModel(key: string | null | undefined): PictureModelDef | null {
  return PICTURE_MODELS.find(m => m.key === key) ?? null
}

export function providerOfModel(key: string | null | undefined): PictureProviderKey | null {
  return pictureModel(key)?.provider ?? null
}

export function modelsOfProvider(provider: PictureProviderKey | null | undefined): PictureModelDef[] {
  return PICTURE_MODELS.filter(m => m.provider === provider)
}

/** "Antigravity (Gemini Ultra) · Nano Banana 3": what a picture in flight or a section header says. */
export function pictureChoiceLabel(modelKey: string | null | undefined): string {
  const model = pictureModel(modelKey)
  if (!model) return modelKey || ''
  return `${pictureProvider(model.provider)?.label ?? model.provider} · ${model.label}`
}

/**
 * The model a request gets when it names none (or the legacy key): the person's own subscriptions before paid
 * pictures. Antigravity's Nano Banana 3 first (the owner, 15 Dec 2026: NB3 is the default picture maker everywhere,
 * no more generic GPT faces), then the ChatGPT plan where it is the default here (his village since 11 Nov), then
 * Nano Banana 2 on OpenRouter (also when nothing is available: the route then says why). The package has no
 * Antigravity and no plan default (scripts/slim/cut.config.mjs), so it still lands on OpenRouter.
 */
export function defaultPictureModelFor(available: ReadonlySet<PictureProviderKey>, planIsDefault = true): string {
  if (available.has('antigravity')) return ANTIGRAVITY_MODEL_KEY
  if (planIsDefault && available.has('chatgpt-plan')) return PLAN_MODEL_KEY
  if (available.has('openrouter')) return OPENROUTER_DEFAULT_KEY
  if (available.has('chatgpt-plan')) return PLAN_MODEL_KEY
  return OPENROUTER_DEFAULT_KEY
}

export interface PicturePick {
  provider: PictureProviderKey | null
  model: string | null
  /** The providers the Provider menu lists: the available ones (in PICTURE_PROVIDERS order). */
  providers: PictureProviderDef[]
  /** The models the Model menu lists: the chosen provider's. */
  models: PictureModelDef[]
}

/**
 * What the two menus show. The person's own choice while it is available here; otherwise the default model's
 * provider; otherwise the first available one. A model only ever belongs to the provider shown beside it, so the
 * menus can never say "Antigravity" over an OpenRouter model.
 */
export function resolvePicturePick(input: {
  availability: readonly ProviderAvailability[]
  defaultModel?: string | null
  chosenProvider?: string | null
  chosenModel?: string | null
}): PicturePick {
  const open = new Set(input.availability.filter(a => a.available).map(a => a.key))
  const providers = PICTURE_PROVIDERS.filter(p => open.has(p.key))
  const usable = (key: string | null | undefined): PictureProviderKey | null =>
    key && open.has(key as PictureProviderKey) ? (key as PictureProviderKey) : null
  const provider = usable(input.chosenProvider)
    ?? usable(providerOfModel(input.chosenModel))
    ?? usable(providerOfModel(input.defaultModel))
    ?? providers[0]?.key
    ?? null
  const models = modelsOfProvider(provider)
  const inProvider = (key: string | null | undefined) => (key && models.some(m => m.key === key) ? key : null)
  const model = inProvider(input.chosenModel) ?? inProvider(input.defaultModel) ?? models[0]?.key ?? null
  return { provider, model, providers, models }
}
