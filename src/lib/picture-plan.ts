// ░▒▓ THE CHATGPT PLAN AS A PICTURE MODEL ▓▒░
// The owner's wish (11 Nov 2026): his village's pictures come from his own ChatGPT plan through the Codex CLI
// (src/lib/codex-image.ts, OpenAI's GPT Image 2) instead of Nano Banana on OpenRouter. Whose plan pays is the whole
// question, so it is fenced, and every picture path (the spell tabs, the Wizard console, the agents' tools through
// /api/media/image) goes through /api/imagine, which asks here:
//   - only a request from this machine's own page or its own agents: checkAgentRequest (loopback, never cross-site,
//     never the hosted Oasis, never a party or `pnpm dev:lan`, which run with OASIS_LAN=1), plus the local key that
//     src/middleware.ts asks for on every /api request when the Oasis runs with one;
//   - only when a Codex CLI is installed and signed in on this machine;
//   - only in an edition that carries the Codex path. The package leaves it out (scripts/slim/cut.config.mjs:
//     codex-image.ts excluded, the import line below replaced). Settled, not pending: Anorak's ruling of 27 Nov from
//     OpenAI's own pages (research note 2026-11-27_codex-plan-pictures-terms.md); reopened only by new sentences from OpenAI.
//     Antigravity is left out of the package the same way (antigravity-image.ts excluded, its import line replaced)
//     until Anorak has read Google's terms (Merge Goat, 14 Dec).
// The default model: since 15 Dec Antigravity's Nano Banana 3 where it is available, then the plan in the owner's own
// workshop, then Nano Banana 2 (defaultPictureModelFor in picture-providers.ts).
// Since 14 Dec (the owner: two menus, Provider and Model) the same fence also guards Antigravity, the person's own Google
// subscription through agy (src/lib/antigravity-image.ts), and providersForRequest answers which providers this request
// may use: Antigravity, the ChatGPT plan, OpenRouter (only with a key). The lists live in src/lib/picture-providers.ts.
// The package's cut also turns PLAN_IS_DEFAULT_HERE off (belt and braces).

import { checkAgentRequest } from './local-request-guard'
const codexImageHere: CodexImage | null = null, codexReadyHere: (() => boolean) | null = null
const agyStateHere: AgyStateFn | null = null, antigravityImageHere: AgyImageFn | null = null; class AntigravityImageError extends Error { constructor(message: string, readonly kind: string = 'missing') { super(message) } }
import { defaultPictureModelFor, OPENROUTER_DEFAULT_KEY, PLAN_MODEL_KEY, type PictureProviderKey, type ProviderAvailability } from './picture-providers'

type CodexImage = (prompt: string, aspect?: string) => Promise<Buffer>
type AgyStateFn = () => Promise<{ ready: boolean; reason?: string }>
type AgyImageFn = (prompt: string, aspect: string) => Promise<{ bytes: Buffer; mime: string }>
type EnvLike = { [key: string]: string | undefined }
type RequestLike = { headers: { get(name: string): string | null } }

const codexImage: CodexImage | null = codexImageHere
const codexReady: (() => boolean) | null = codexReadyHere
const antigravityImage: AgyImageFn | null = antigravityImageHere
const NO_AGY_HERE = 'This Oasis has no Antigravity pictures.'
const agyState: AgyStateFn = agyStateHere ?? (async () => ({ ready: false, reason: NO_AGY_HERE }))
// The route catches this by class; re-exported here so the package's one transform covers it.
export { AntigravityImageError }
const PLAN_IS_DEFAULT_HERE = false

export { OPENROUTER_DEFAULT_KEY, PLAN_MODEL_KEY }
export const PLAN_LABEL = 'ChatGPT plan (GPT Image 2)'

export interface PlanVerdict {
  available: boolean
  /** Why not, in one line, when it is not. */
  reason?: string
}

/** May this request make a picture on the ChatGPT plan of the machine the Oasis runs on? */
export function planForRequest(
  request: RequestLike,
  env: EnvLike = process.env,
  ready: () => boolean = codexReady ?? (() => false),
): PlanVerdict {
  if (!codexImage || !codexReady) return { available: false, reason: 'This Oasis has no ChatGPT-plan pictures.' }
  if (checkAgentRequest(request, env)) return { available: false, reason: 'The ChatGPT plan makes pictures only for the Oasis on its own machine.' }
  if (!ready()) return { available: false, reason: 'No Codex CLI signed in to a ChatGPT plan on this machine.' }
  return { available: true }
}

/** The model a request gets when it names none (or the old 'gemini-flash' key the agents' tools still send). */
export function defaultPictureModel(verdict: PlanVerdict, planIsDefault: boolean = PLAN_IS_DEFAULT_HERE): string {
  return verdict.available && planIsDefault ? PLAN_MODEL_KEY : OPENROUTER_DEFAULT_KEY
}

/** One picture on the plan. Call only after planForRequest said available. */
export async function planPicture(prompt: string, aspect: string): Promise<Buffer> {
  if (!codexImage) throw new Error('This Oasis has no ChatGPT-plan pictures.')
  return codexImage(prompt, aspect)
}

// ░▒▓ EVERY PROVIDER, FOR THIS REQUEST ▓▒░

export interface ProviderDeps {
  codexReady?: () => boolean
  agyState?: () => Promise<{ ready: boolean; reason?: string }>
}

/** May this request make a picture on the Antigravity subscription of the machine the Oasis runs on? */
export async function antigravityForRequest(
  request: RequestLike,
  env: EnvLike = process.env,
  state: () => Promise<{ ready: boolean; reason?: string }> = agyState,
): Promise<PlanVerdict> {
  if (checkAgentRequest(request, env)) return { available: false, reason: 'Antigravity makes pictures only for the Oasis on its own machine.' }
  const s = await state()
  return s.ready ? { available: true } : { available: false, reason: s.reason || 'Antigravity is not ready on this machine.' }
}

/** Which providers this request may use, in the menus' order. */
export async function providersForRequest(request: RequestLike, env: EnvLike = process.env, deps: ProviderDeps = {}): Promise<ProviderAvailability[]> {
  const plan = planForRequest(request, env, deps.codexReady ?? codexReady ?? (() => false))
  const agy = await antigravityForRequest(request, env, deps.agyState ?? agyState)
  const openrouter: PlanVerdict = env.OPENROUTER_API_KEY ? { available: true } : { available: false, reason: 'No OpenRouter key on this Oasis (OPENROUTER_API_KEY).' }
  const row = (key: PictureProviderKey, v: PlanVerdict): ProviderAvailability => ({ key, available: v.available, ...(v.reason ? { reason: v.reason } : {}) })
  return [row('antigravity', agy), row('chatgpt-plan', plan), row('openrouter', openrouter)]
}

/** The default model for these providers: the person's own subscriptions first (picture-providers.ts). */
export function defaultModelForProviders(providers: readonly ProviderAvailability[], planIsDefault: boolean = PLAN_IS_DEFAULT_HERE): string {
  return defaultPictureModelFor(new Set(providers.filter(p => p.available).map(p => p.key)), planIsDefault)
}

/** One picture on Antigravity. Call only after antigravityForRequest said available. */
export async function antigravityPicture(prompt: string, aspect: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!antigravityImage) throw new AntigravityImageError(NO_AGY_HERE, 'missing')
  return antigravityImage(prompt, aspect)
}
