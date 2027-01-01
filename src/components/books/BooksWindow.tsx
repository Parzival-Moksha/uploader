'use client'

import { useEffect, useState } from 'react'
import { KitPanel } from '@/components/ui-kit'
import { raiseLayer, useLayer } from '@/lib/ui-kit/layers'
import { useOasisStore } from '@/store/oasisStore'
import { villageAgentKey } from '@/lib/village/village-layout'
import { engineAgents, screenAgent } from '@/lib/books/screen-agent'
import { KitSelectField } from '@/components/ui-kit'
import { putScreen, useBooks, type ScreenSide } from './books-client'
import { BooksView, type BooksTab } from './BooksView'
import { OPEN_BOOKS_EVENT } from './open-books'

/** Receipts & Books as a window over the world. Esc, ✕ or a press beside it closes it. */
export function BooksWindow() {
  const [open, setOpen] = useState<BooksTab | null>(null)
  const close = () => setOpen(null)
  const z = useLayer('books', 'panel', !!open, close)
  useEffect(() => {
    const show = (event: Event) => { setOpen((event as CustomEvent<BooksTab | undefined>).detail ?? 'receipts'); raiseLayer('books', 'panel') }
    window.addEventListener(OPEN_BOOKS_EVENT, show)
    return () => window.removeEventListener(OPEN_BOOKS_EVENT, show)
  }, [])
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60" style={{ zIndex: z - 1 }} onClick={close} />
      <KitPanel title="Receipts & Books" onClose={close} data-ui-panel="books" role="dialog" aria-label="Receipts and books" onPointerDown={() => raiseLayer('books', 'panel')}
        className="bk-window fixed" style={{ zIndex: z, inset: 'max(10px, 3vh) max(8px, 3vw)' }}>
        <BooksView key={open} start={open} headExtra={<WhereItStands />} />
      </KitPanel>
    </>
  )
}

/** The big screen in the world: beside whom, and on which side. */
function WhereItStands() {
  const { screenAgentId, screenSide } = useBooks()
  const engine = useOasisStore(s => s.agentEngine)
  const here = engineAgents(engine), beside = screenAgent(here, screenAgentId)?.key ?? screenAgentId
  const agents = here.map(a => ({ value: villageAgentKey(a), label: a.name })).sort((a, b) => a.label.localeCompare(b.label))
  if (!agents.length && !screenAgentId) return null
  if (beside && !agents.some(a => a.value === beside)) agents.push({ value: beside, label: 'Somebody who is away' })
  return (
    <span className="bk-where">
      <span>Big screen in the world</span>
      <KitSelectField aria-label="Big screen in the world" value={beside ?? ''} options={[{ value: '', label: 'None' }, ...agents.map(a => ({ ...a, label: `Beside ${a.label}` }))]} onChange={e => void putScreen({ screenAgentId: e.target.value || null })} />
      {screenAgentId && <KitSelectField aria-label="On which side" value={screenSide} options={[{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'behind', label: 'Behind' }]} onChange={e => void putScreen({ screenSide: e.target.value as ScreenSide })} />}
    </span>
  )
}
