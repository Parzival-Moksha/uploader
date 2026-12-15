// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// /api/imagine — Text-to-Image: OpenRouter models by name; the owner's own ChatGPT plan (Codex CLI, GPT Image 2) where
// src/lib/picture-plan.ts allows it (this machine's own page and agents only; his village's default)
// ─═̷─═̷─🎨─═̷─═̷─ Prompt → Gemini → base64 PNG → disk → URL ─═̷─═̷─🎨─═̷─═̷─
//
// Full-res image saved to public/generated-images/{id}.{ext}
// Tile version (256×256 JPEG q70, ~8-15KB) for ground textures.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { NextRequest, NextResponse } from 'next/server'
import { writeFileSync, mkdirSync, existsSync } from 'fs'
import { join } from 'path'
import { deriveImageTitle } from '@/lib/conjure/derive-image-title'
import { emitWorldEvent } from '@/lib/mcp/world-events'
import { isHostedOasis } from '@/lib/oasis-profile'
import { AntigravityImageError, antigravityForRequest, antigravityPicture, defaultModelForProviders, planForRequest, planPicture, providersForRequest, OPENROUTER_DEFAULT_KEY, PLAN_LABEL, PLAN_MODEL_KEY } from '@/lib/picture-plan'
import { ANTIGRAVITY_MODEL_KEY, LEGACY_DEFAULT_KEY, providerOfModel } from '@/lib/picture-providers'

// 2026-11-11, the owner: his pictures go through his ChatGPT plan ("the same trick" as cb_video's codex_image.py), not
// Nano Banana on OpenRouter (6 cents a picture). Fenced since 27 Nov (Anorak): the plan answers only this machine's
// own page and agents, with a signed-in Codex CLI, in an edition that carries it (src/lib/picture-plan.ts). There it is
// the default, and the legacy 'gemini-flash' key that the agents' generate_image tool and /api/media/image send maps
// to it; everywhere else (hosted, a party, the package) the default and 'gemini-flash' are Nano Banana 2, and asking
// for the plan by name is refused. Nano Banana 2 is the automatic fallback when Codex fails (logged out, quota).
// Models with image options go to OpenRouter's dedicated Images API.
// 14 Dec (the owner: Provider and Model menus, "so every user always knows whether they are spending OpenRouter money
// or their own subscription"): Antigravity, the person's own Google subscription through agy, is a third provider behind
// the same fence. A model the request NAMED is never swapped for a paid one: when the plan or Antigravity fails, the
// answer says why. Only a request that named no model (the agents' tools, the legacy key) still falls back to Nano
// Banana 2, as before. GET also lists every provider with whether this request may use it.
type ImagesOptions = {
  size?: '1024x1024'
  aspect_ratio?: '1:1'
  quality?: 'medium'
  resolution?: '1K'
}
const IMAGINE_MODELS: Record<string, { id: string; label: string; images?: ImagesOptions }> = {
  [PLAN_MODEL_KEY]:  { id: 'codex', label: PLAN_LABEL },
  [ANTIGRAVITY_MODEL_KEY]: { id: 'antigravity', label: 'Antigravity (Nano Banana 3)' },
  'nano-banana-2':   { id: 'google/gemini-3.1-flash-image-preview', label: 'Nano Banana 2' },
  'google/gemini-nano-banana-3': {
    id: 'google/gemini-nano-banana-3', label: 'Nano Banana 3', images: { aspect_ratio: '1:1', resolution: '1K' },
  },
  'nano-banana-pro': { id: 'google/gemini-3-pro-image-preview',     label: 'Nano Banana Pro' },
  'gpt-image-2':     { id: 'openai/gpt-5.4-image-2',                label: 'GPT Image 2' },
  // The newest GPT image model on OpenRouter (28 Nov, its model list): Flare is Sunburst's price (4.4 cents at medium,
  // measured) in a third of the time (9 s against 26 s). The owner at the event: 'we need to have GPT image 2.5'.
  'gpt-image-2.6':   { id: 'openai/gpt-image-2.6-flare',            label: 'GPT Image 2.6', images: { size: '1024x1024', quality: 'medium' } },
  'openai/gpt-image-2.5-sunburst': {
    id: 'openai/gpt-image-2.5-sunburst', label: 'GPT Image 2.5 Sunburst', images: { aspect_ratio: '1:1', quality: 'medium' },
  },
  'riverflow':       { id: 'sourceful/riverflow-v2-fast',           label: 'Riverflow v2' },
  'flux-klein':      { id: 'black-forest-labs/flux.2-klein-4b',     label: 'FLUX Klein' },
  'seedream':        { id: 'bytedance-seed/seedream-4.5',           label: 'Seedream 4.5' },
}
const FALLBACK_MODEL = OPENROUTER_DEFAULT_KEY
const IMAGE_DIR = 'generated-images'

// GET /api/imagine — what the picture panels may offer this request: { plan, planLabel, defaultModel, providers }.
export async function GET(request: NextRequest) {
  const verdict = planForRequest(request)
  const providers = await providersForRequest(request)
  return NextResponse.json(
    { plan: verdict.available, planLabel: PLAN_LABEL, defaultModel: defaultModelForProviders(providers), providers, ...(verdict.reason ? { planReason: verdict.reason } : {}) },
    { headers: { 'cache-control': 'no-store' } },
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// POST /api/imagine — Generate an image from text
// ═══════════════════════════════════════════════════════════════════════════════

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { prompt, model: modelKey } = body
    const plan = planForRequest(request)
    const named = typeof modelKey === 'string' && modelKey !== LEGACY_DEFAULT_KEY && !!IMAGINE_MODELS[modelKey]
    const providers = named ? null : await providersForRequest(request)
    const askedKey = named ? modelKey as string : defaultModelForProviders(providers ?? [])
    if (askedKey === PLAN_MODEL_KEY && !plan.available) {
      return NextResponse.json({ error: plan.reason || 'The ChatGPT plan is not available here.' }, { status: 403 })
    }
    if (askedKey === ANTIGRAVITY_MODEL_KEY) {
      const agy = await antigravityForRequest(request)
      if (!agy.available) return NextResponse.json({ error: agy.reason || 'Antigravity is not available here.' }, { status: 403 })
    }
    const selectedModel = IMAGINE_MODELS[askedKey]

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 })
    }
    if (prompt.length > 2000) {
      return NextResponse.json({ error: 'Prompt too long (2000 char max)' }, { status: 400 })
    }

    // ░▒▓ THE PERSON'S OWN SUBSCRIPTIONS: Codex's image tool (ChatGPT plan) or agy's image generator (Antigravity) ▓▒░
    let codexPng: Buffer | null = null
    let ownMime = 'image/png'
    let usedModel = selectedModel
    let usedKey = askedKey
    const aspect = typeof body.aspect === 'string' && /^\d+:\d+$/.test(body.aspect) ? body.aspect : '1:1'
    if (selectedModel.id === 'codex' || selectedModel.id === 'antigravity') {
      const who = selectedModel.id === 'codex' ? 'Codex (ChatGPT plan)' : 'Antigravity'
      try {
        if (selectedModel.id === 'codex') {
          codexPng = await planPicture(prompt.trim(), aspect)
        } else {
          const picture = await antigravityPicture(prompt.trim(), aspect)
          codexPng = picture.bytes
          ownMime = picture.mime
        }
      } catch (e) {
        const message = (e as Error).message
        if (named) {
          // Chosen by name: never swapped for a paid picture. Say why instead.
          console.warn(`[Imagine] ${who} failed (named, no paid fallback):`, message)
          const status = e instanceof AntigravityImageError
            ? (e.kind === 'quota' ? 429 : e.kind === 'busy' ? 503 : e.kind === 'signed-out' || e.kind === 'missing' ? 403 : 502)
            : 502
          return NextResponse.json({ error: message || `${who} made no picture.` }, { status })
        }
        // Antigravity failed on a picture nobody named: the next free default (the ChatGPT plan, where it is this
        // request's next pick) before a paid one (Merge Goat, 15 Dec: keep more of his pictures free).
        const nextKey = selectedModel.id === 'antigravity' && providers
          ? defaultModelForProviders(providers.map(p => (p.key === 'antigravity' ? { ...p, available: false } : p)))
          : FALLBACK_MODEL
        if (nextKey === PLAN_MODEL_KEY && plan.available) {
          console.warn(`[Imagine] ${who} failed, trying the ChatGPT plan:`, message)
          try {
            codexPng = await planPicture(prompt.trim(), aspect)
            ownMime = 'image/png'
            usedModel = IMAGINE_MODELS[PLAN_MODEL_KEY]
            usedKey = PLAN_MODEL_KEY
          } catch (planError) {
            console.warn('[Imagine] Codex (ChatGPT plan) failed too, falling back to OpenRouter:', (planError as Error).message)
          }
        }
        if (!codexPng) {
          if (nextKey !== PLAN_MODEL_KEY) console.warn(`[Imagine] ${who} failed, falling back to OpenRouter:`, message)
          usedModel = IMAGINE_MODELS[FALLBACK_MODEL]
          usedKey = FALLBACK_MODEL
        }
      }
    }
    let imageBase64: string | null = null
    if (!codexPng) {
      // Local mode — no credits. Bring your own API keys.

      const apiKey = process.env.OPENROUTER_API_KEY
      if (!apiKey) {
        return NextResponse.json({ error: 'LLM provider not configured' }, { status: 500 })
      }

      // ░▒▓ CALL OPENROUTER — selected image model ▓▒░
      if (usedModel.images) {
        const imagesResponse = await fetch('https://openrouter.ai/api/v1/images', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://04515.xyz', 'X-Title': 'Oasis Imagine' },
          body: JSON.stringify({ model: usedModel.id, prompt: prompt.trim(), n: 1, ...usedModel.images }),
        })
        if (!imagesResponse.ok) {
          console.error('[Imagine] OpenRouter images error:', imagesResponse.status, (await imagesResponse.text()).slice(0, 500))
          return NextResponse.json({ error: 'Image generation failed' }, { status: 502 })
        }
        const images = await imagesResponse.json() as { data?: Array<{ b64_json?: string; url?: string; media_type?: string }> }
        const first = images.data?.[0]
        imageBase64 = first?.b64_json ? `data:${first.media_type || 'image/png'};base64,${first.b64_json}` : first?.url || null
        if (!imageBase64) return NextResponse.json({ error: 'No image in model response' }, { status: 502 })
      } else {
      const llmResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://04515.xyz',
          'X-Title': 'Oasis Imagine',
        },
        body: JSON.stringify({
          model: usedModel.id,
          messages: [
            { role: 'user', content: `Generate an image: ${prompt.trim()}. Output ONLY the image, no text.` },
          ],
        }),
      })

      if (!llmResponse.ok) {
        const err = await llmResponse.text()
        console.error('[Imagine] OpenRouter error:', llmResponse.status, err.slice(0, 500))
        return NextResponse.json({ error: 'Image generation failed' }, { status: 502 })
      }

      const data = await llmResponse.json()
      // ░▒▓ DEBUG — dump full response shape to diagnose extraction failures ▓▒░
      console.log('[Imagine] Response keys:', Object.keys(data))
      console.log('[Imagine] Full response (truncated):', JSON.stringify(data).slice(0, 1500))
      imageBase64 = extractImageFromResponse(data)
      if (!imageBase64) {
        console.error('[Imagine] No image extracted. Response shape:', JSON.stringify(data).slice(0, 2000))
        return NextResponse.json({ error: 'No image in model response' }, { status: 502 })
      }
      }
    }

    // ░▒▓ SAVE TO DISK ▓▒░
    const imageId = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const dir = join(process.cwd(), 'public', IMAGE_DIR)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })

    // Handle both base64 data URIs and remote URLs
    let buffer: Buffer
    let mimeType: string
    if (codexPng) {
      buffer = codexPng
      mimeType = ownMime
    } else if (!imageBase64) {
      return NextResponse.json({ error: 'No image in model response' }, { status: 502 })
    } else if (imageBase64.startsWith('http://') || imageBase64.startsWith('https://')) {
      // Remote URL — download it
      console.log(`[Imagine] Downloading remote image: ${imageBase64.slice(0, 120)}...`)
      const imgRes = await fetch(imageBase64)
      if (!imgRes.ok) {
        console.error('[Imagine] Failed to download image:', imgRes.status)
        return NextResponse.json({ error: 'Failed to download generated image' }, { status: 502 })
      }
      buffer = Buffer.from(await imgRes.arrayBuffer())
      mimeType = imgRes.headers.get('content-type') || 'image/png'
    } else {
      const decoded = decodeBase64Image(imageBase64)
      buffer = decoded.buffer
      mimeType = decoded.mimeType
    }
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'
    const filename = `${imageId}.${ext}`
    writeFileSync(join(dir, filename), buffer)
    console.log(`[Imagine] Saved full image: ${filename} (${(buffer.length / 1024).toFixed(1)}KB) model=${codexPng ? usedKey : usedModel.id}`)

    // ░▒▓ TILE VERSION — 256×256 JPEG for ground textures (~8-15KB) ▓▒░
    let tileFilename = filename // fallback: same as full
    try {
      const sharp = (await import('sharp')).default
      const tileBuffer = await sharp(buffer)
        .resize(256, 256, { fit: 'cover' })
        .jpeg({ quality: 70 })
        .toBuffer()
      tileFilename = `${imageId}_tile.jpg`
      writeFileSync(join(dir, tileFilename), tileBuffer)
      console.log(`[Imagine] Saved tile: ${tileFilename} (${(tileBuffer.length / 1024).toFixed(1)}KB)`)
    } catch (e) {
      console.warn('[Imagine] sharp unavailable, tile = full image:', (e as Error).message)
    }

    const trimmedPrompt = prompt.trim()
    const title = deriveImageTitle(trimmedPrompt)
    const url = `/${IMAGE_DIR}/${filename}`
    const tileUrl = `/${IMAGE_DIR}/${tileFilename}`
    const createdAt = new Date().toISOString()

    // Fan out to any open Wizard Console gallery so agent-driven generations
    // (e.g. conjure_framed_picture) land alongside manual ones. Empty worldId
    // = global event; the gallery is per-user, not per-world.
    // Not on the hosted Oasis: there the stream reaches every visitor, so each visitor's picture and prompt landed in
    // every other visitor's gallery (the owner at the event, 28 Nov: two lighthouses he never cast). The caster's own
    // page adds the picture from this answer.
    if (!isHostedOasis()) {
      emitWorldEvent('generated_image_added', '', {
        image: { id: imageId, prompt: trimmedPrompt, url, tileUrl, createdAt, title },
      })
    }

    return NextResponse.json({
      id: imageId,
      url,
      tileUrl,
      prompt: trimmedPrompt,
      title,
      createdAt,
      model: usedKey,
      provider: providerOfModel(usedKey),
    }, { status: 201 })

  } catch (err) {
    console.error('[Imagine] Unexpected error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMAGE EXTRACTION — Handle multiple response formats from multimodal models
// ═══════════════════════════════════════════════════════════════════════════════

function extractImageFromResponse(data: Record<string, unknown>): string | null {
  // ─═̷─ Strategy: try every known response format, return first hit ─═̷─

  // ═══ FORMAT A: OpenAI images/generations style — data[].url or data[].b64_json ═══
  const topData = data.data as Array<{ url?: string; b64_json?: string }> | undefined
  if (Array.isArray(topData)) {
    for (const item of topData) {
      if (item.b64_json) return `data:image/png;base64,${item.b64_json}`
      if (item.url) return item.url
    }
  }

  // ═══ FORMAT B: Chat completions — choices[].message.content ═══
  const choices = data.choices as Array<{ message: { content: unknown } }> | undefined
  const message = choices?.[0]?.message
  if (message) {
    const content = message.content

    // B1: content is array with multimodal parts
    if (Array.isArray(content)) {
      for (const part of content) {
        // OpenAI/Gemini style: { type: "image_url", image_url: { url: "data:..." } }
        if (part?.type === 'image_url' && part.image_url?.url) {
          return part.image_url.url as string
        }
        // Anthropic style: { type: "image", source: { data: "...", media_type: "image/png" } }
        if (part?.type === 'image' && part.source?.data) {
          const mime = part.source.media_type || 'image/png'
          return `data:${mime};base64,${part.source.data}`
        }
        // Inline base64 in text part
        if (part?.type === 'text' && typeof part.text === 'string') {
          const match = part.text.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/)
          if (match) return match[0]
        }
        // Direct URL in content part
        if (typeof part === 'string') {
          const match = part.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/)
          if (match) return match[0]
        }
      }
    }

    // B2: content is string with inline data URI or URL
    if (typeof content === 'string') {
      const match = content.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/)
      if (match) return match[0]
      // Some models return a raw URL to the generated image
      const urlMatch = content.match(/https?:\/\/[^\s"']+\.(png|jpg|jpeg|webp|gif)/i)
      if (urlMatch) return urlMatch[0]
    }
  }

  // ═══ FORMAT C: Deep scan — recursively look for any base64 image or URL in the response ═══
  const jsonStr = JSON.stringify(data)
  // Look for data URIs
  const dataUriMatch = jsonStr.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]{100,}/)
  if (dataUriMatch) return dataUriMatch[0]
  // Look for b64_json fields
  const b64Match = jsonStr.match(/"b64_json"\s*:\s*"([A-Za-z0-9+/=]{100,})"/)
  if (b64Match) return `data:image/png;base64,${b64Match[1]}`
  // Look for image URLs
  const imgUrlMatch = jsonStr.match(/"(https?:\/\/[^"]+\.(png|jpg|jpeg|webp))"/i)
  if (imgUrlMatch) return imgUrlMatch[1]

  return null
}

function decodeBase64Image(dataUri: string): { buffer: Buffer; mimeType: string } {
  // data:image/png;base64,iVBOR...
  const match = dataUri.match(/^data:(image\/[^;]+);base64,(.+)$/)
  if (match) {
    return {
      mimeType: match[1],
      buffer: Buffer.from(match[2], 'base64'),
    }
  }
  // Raw base64 without data URI prefix
  return {
    mimeType: 'image/png',
    buffer: Buffer.from(dataUri, 'base64'),
  }
}

// ▓▓▓▓【I̸M̸A̸G̸I̸N̸E̸】▓▓▓▓ॐ▓▓▓▓【F̸O̸R̸G̸E̸】▓▓▓▓
