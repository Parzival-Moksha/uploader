// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// /api/craft/stream — STREAMING LLM procedural geometry
// ─═̷─═̷─ॐ─═̷─═̷─ Tokens flow → objects materialize one by one ─═̷─═̷─ॐ─═̷─═̷─
// Same auth + credit logic as /api/craft, but streams raw LLM text
// so the frontend can parse partial JSON and render objects incrementally.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { premiumCraftBudgetResponse, prepareCraftRequest } from '@/lib/demo-craft-budget'
import { CRAFT_INTERRUPT_HEADER, CRAFT_MAX_MS, craftShouldStop } from '@/lib/craft-limits'
import { extractPartialCraftData } from '@/lib/craft-stream'
import { NextRequest } from 'next/server'
import { claudeCodeCraftModel, craftChoices, isSubscription, normalizeCraftChoice } from '@/lib/craft-models'
import { claudeCodeCraftResponse } from '@/lib/craft-claude-code'
import { craftDelivery } from '@/lib/craft-delivery'
import { directCraftRequest } from '@/lib/craft-direct.server'
import { isHostedOasis } from '@/lib/oasis-profile'
import { guardAgentRoute } from '@/lib/local-request-guard'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { prompt, model: requestedModel } = body

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return new Response(JSON.stringify({ error: 'Prompt is required' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    }
    if (prompt.length > 2000) {
      return new Response(JSON.stringify({ error: 'Prompt too long' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    }

    const id = typeof requestedModel === 'string' ? requestedModel.trim().toLowerCase() : ''
    // Old CLI ids must never fall through to a metered OpenRouter request.
    if (id.endsWith('-cli')) return Response.json({ error: 'This CLI cannot run Craft without tools. Choose another model.' }, { status: 400 })
    const selected = craftChoices.find(m => m.id === (claudeCodeCraftModel(id) ? normalizeCraftChoice(id) : id))
    const startedAt = Date.now()
    const deadline = AbortSignal.timeout(CRAFT_MAX_MS)
    const signal = AbortSignal.any([request.signal, deadline])
    const markInterruption = request.headers.get(CRAFT_INTERRUPT_HEADER) === 'rs'
    let actualModel: string
    let provider: string
    let llmResponse: Response
    if (selected && selected.provider !== 'openrouter') {
      const denied = guardAgentRoute(request)
      if (denied || isHostedOasis()) return denied ?? new Response(null, { status: 403 })
      if (isSubscription(selected.provider)) {
        return await claudeCodeCraftResponse(prompt, selected.cliModel!, signal, markInterruption)
      }
      const pending = directCraftRequest(selected, prompt, signal)
      if (!pending) return Response.json({ error: 'Add this API key in Keychain first.' }, { status: 409 })
      llmResponse = await pending
      actualModel = selected.id
      provider = selected.provider
    } else {
      const apiKey = process.env.OPENROUTER_API_KEY
      if (!apiKey) return Response.json({ error: 'OpenRouter is not configured.' }, { status: 503 })
      const craft = prepareCraftRequest(prompt, requestedModel, signal)
      if (!craft) return premiumCraftBudgetResponse()
      provider = 'openrouter'
      actualModel = craft.body.model
      llmResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json',
          'HTTP-Referer': 'https://parzival.dev', 'X-Title': 'Oasis Craft Stream',
        },
        signal: craft.signal,
        body: JSON.stringify({ ...craft.body, stream: true }),
      })
    }

    if (!llmResponse.ok || !llmResponse.body) {
      await llmResponse.body?.cancel().catch(() => {})
      const refused = [401, 403, 429].includes(llmResponse.status)
      return Response.json({ error: refused ? 'Check your API key and usage limit, or choose another model.' : 'LLM request failed' },
        { status: refused ? llmResponse.status : 502 })
    }

    // Transform provider SSE → raw text stream for the frontend
    const encoder = new TextEncoder()
    const decoder = new TextDecoder()
    const upstreamReader = llmResponse.body.getReader()

    const delivery = craftDelivery(markInterruption)
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      pull: delivery.pull,
      cancel() { cancelled = true; return upstreamReader.cancel() },
      async start(controller) {
        let sseBuffer = ''
        // A craft ends (lib/craft-limits.ts): at the piece cap or the time cap the answer closes with what it has and the
        // model is stopped, so a runaway (the owner's crocodile, 3 Dec: "kept adding to the tail") ends and stops costing.
        let text = ''
        let countedAt = 0
        const reachedLimit = () => deadline.aborted && signal.reason === deadline.reason
        try {
          outer: while (true) {
            const { done, value } = await upstreamReader.read()
            if (cancelled) return
            if (reachedLimit()) {
              void upstreamReader.cancel().catch(() => {})
              delivery.finishAtLimit(controller)
              return
            }
            if (done) break

            sseBuffer += decoder.decode(value, { stream: true })
            const lines = sseBuffer.split('\n')
            sseBuffer = lines.pop() || '' // keep incomplete line

            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const data = line.slice(5).trim()
              if (data === '[DONE]') continue
              let parsed
              try { parsed = JSON.parse(data) } catch { continue }
              if (parsed?.error || parsed?.type === 'error') {
                void upstreamReader.cancel().catch(() => {})
                delivery.interrupt(controller)
                return
              }
              const content = provider === 'anthropic'
                ? parsed?.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && parsed.delta.text
                : parsed?.choices?.[0]?.delta?.content
              if (typeof content === 'string' && content) {
                controller.enqueue(encoder.encode(content))
                text += content
              }
            }
            // Pieces counted every ~2 KB (the parse reads the whole text so far); the clock every chunk.
            let pieces = 0
            if (text.length - countedAt > 2048) {
              countedAt = text.length
              pieces = extractPartialCraftData(text).objects.length
            }
            const stop = craftShouldStop(pieces, Date.now() - startedAt)
            if (stop) {
              console.warn(`[Craft:Stream] stopped (${stop}) after ${Math.round((Date.now() - startedAt) / 1000)} s, ${text.length} chars`)
              void upstreamReader.cancel().catch(() => {})
              if (stop === 'time') {
                delivery.finishAtLimit(controller)
                return
              }
              break outer
            }
          }
          if (!cancelled) controller.close()
        } catch {
          if (cancelled) return
          if (reachedLimit()) delivery.finishAtLimit(controller)
          else delivery.interrupt(controller)
        }
      },
    }, delivery.strategy)


    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Craft-Actual-Model': actualModel,
        'X-Craft-Provider': provider,
        'X-Content-Type-Options': 'nosniff',
        // The deployed Oasis sits behind nginx, which held the whole craft until its end (1 Dec: 29 pieces in one
        // 6 KB chunk after 45 s); 'no' lets each piece through as it is made.
        'X-Accel-Buffering': 'no',
      },
    })

  } catch {
    return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
}
