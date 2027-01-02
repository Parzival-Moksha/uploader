'use client'

import { useState } from 'react'
import { KitChip, KitPanel, KitTextField } from '@/components/ui-kit'
import { LOCAL_SLIDE_KINDS, makeLocalSlides, type LocalSlideKind } from '@/lib/slide-local'
import type { FreshSlide } from '@/lib/slide-manage'

export function SlideLocalForm({ kind, room, onClose, onAdd }: {
  kind: LocalSlideKind
  room: number
  onClose: () => void
  onAdd: (slides: FreshSlide[]) => void
}) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const name = LOCAL_SLIDE_KINDS.find(item => item.id === kind)?.label
  return (
    <div className="absolute bottom-full left-0 z-30 mb-2 w-80 max-w-[85vw]">
      <KitPanel title={name}>
        <form className="grid gap-3 text-sm" aria-label={name}
          onKeyDown={event => {
            event.stopPropagation()
            if (event.key === 'Escape') onClose()
          }}
          onSubmit={event => {
            event.preventDefault()
            try {
              onAdd(makeLocalSlides(kind, title, body, room))
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : 'The slide could not be drawn.')
            }
          }}>
          <KitTextField label="Title" autoFocus value={title} maxLength={100} onChange={event => setTitle(event.target.value)} />
          {kind === 'qr'
            ? <KitTextField label="Link" type="url" required value={body} maxLength={213} onChange={event => setBody(event.target.value)} />
            : <KitTextField label={kind === 'reveal' ? 'One reveal per line' : 'Slide text'} multiline rows={4} maxLength={700} value={body} onChange={event => setBody(event.target.value)} />}
          {kind === 'reveal' && <p>Each line gets a slide. Press Next to reveal it.</p>}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <KitChip type="submit">{kind === 'reveal' ? 'Add reveal' : 'Add slide'}</KitChip>
            <KitChip type="button" onClick={onClose}>Cancel</KitChip>
          </div>
        </form>
      </KitPanel>
    </div>
  )
}
