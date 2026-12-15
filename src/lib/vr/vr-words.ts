import { clampText3DInput, makeText3DId } from '@/lib/forge/text-3d-object'
import { joinDictation, type DictationLine, type LiveDictation, type LiveDictationHandlers } from '@/lib/voice/live-dictation'
import { startVillageDictation } from '@/lib/voice/dictation-route'
import { startBrowserDictation } from '@/lib/voice/browser-dictation'
import type { useOasisStore } from '@/store/oasisStore'
import type { Page } from './vr-spell-shelf'

type Start = (handlers: LiveDictationHandlers) => Promise<LiveDictation>

/** Words belong to this page only. No agent composer, take, or automatic send. */
export function vrWords(hosted: boolean, redraw: () => void, start: Start = hosted ? startBrowserDictation : startVillageDictation) {
  let phase: 'idle' | 'asking' | 'listening' | 'settling' = 'idle'
  let controller: AbortController | null = null
  let mic: LiveDictation | null = null
  let limit: ReturnType<typeof setTimeout> | null = null
  let text = '', notice = ''
  function release() {
    const old = controller, handle = mic
    controller = null; mic = null; phase = 'idle'
    if (limit !== null) clearTimeout(limit)
    limit = null
    old?.abort(); handle?.cancel()
  }
  function stop() {
    if (!mic || phase !== 'listening') return
    phase = 'settling'
    if (limit !== null) clearTimeout(limit)
    limit = setTimeout(() => { release(); redraw() }, 5000)
    mic.stop()
    redraw()
  }
  function listen() {
    if (controller) return
    const capture = new AbortController()
    controller = capture
    const lines = new Map<number, DictationLine>()
    const done = (message = '') => {
      if (controller !== capture) return
      release()
      notice = message || (text ? '' : 'No words heard. Try again.')
      redraw()
    }
    text = ''; notice = ''; phase = 'asking'
    redraw()
    limit = setTimeout(() => done('Microphone timed out. Try again.'), 30000)
    void start({
      signal: capture.signal,
      onLine(line) {
        if (controller !== capture) return
        lines.set(line.line, line)
        text = clampText3DInput(joinDictation(lines)).trim()
        redraw()
      },
      onDone: () => done(),
      onError: () => done('Check microphone access and speech recognition.'),
    }).then(handle => {
      if (controller !== capture) { handle.cancel(); return }
      mic = handle; phase = 'listening'
      if (limit !== null) clearTimeout(limit)
      limit = setTimeout(stop, 60000)
      redraw()
    }).catch(() => done('Voice typing unavailable. Check your microphone.'))
  }
  function page(s: ReturnType<typeof useOasisStore.getState>, busy: boolean): Page {
    const rows: Page['rows'] = []
    if (phase === 'idle') {
      rows.push({ hit: 'pick:dictate', icon: '●', name: text ? 'Dictate again' : 'Dictate words', disabled: busy,
        sub: busy ? 'Finish your Voice Message first.' : hosted ? 'Uses browser speech recognition' : 'Uses your voice typing settings', run: listen })
      if (text) rows.push({ hit: 'pick:place-words', icon: 'T', name: 'Place words', sub: 'Three metres ahead at reading height',
        apply: ({ position: [x, y, z], yaw }) => {
          const { size, depth, color, toneBias, shininess } = s.text3dSettings
          s.addText3dObject({ id: makeText3DId(), type: 'text_3d', text, fontId: 'helvetiker_regular',
            size, depth, color, toneBias, shininess, position: [x, y + 1.5, z], rotation: [0, yaw, 0], createdAt: Date.now() })
        } })
    } else {
      rows.push(phase === 'listening'
        ? { hit: 'pick:stop-words', name: 'Stop dictation', icon: '■', run: stop }
        : { hit: 'pick:cancel-words', name: 'Cancel', icon: '×', run: () => { release(); redraw() } })
    }
    const preview = text.replace(/\s+/g, ' ')
    for (let i = 0; i < preview.length; i += 60) rows.push({
      hit: 'preview:' + i, name: preview.slice(i, i + 30), sub: preview.slice(i + 30, i + 60), icon: '“', disabled: true, current: true,
    })
    return { title: 'Words in 3D', rows, notice: notice || ({
      idle: 'Review your words before placing them. Up to 240 characters.',
      asking: 'Waiting for the microphone…', listening: 'Listening…', settling: 'Finishing the last words…',
    })[phase] }
  }
  return { page, release, reset() { release(); text = ''; notice = '' } }
}
