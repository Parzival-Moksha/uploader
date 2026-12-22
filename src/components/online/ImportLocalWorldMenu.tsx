'use client'

import { useState } from 'react'
import { KitButton, KitCard, KitSelectField } from '@/components/ui-kit'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import type { OnlineControls } from './online-ui'

export type LocalChoice = Pick<WorldMeta, 'id' | 'name' | 'icon'>

export function ImportLocalWorldMenu({ choices, controls, close }: {
  choices: readonly LocalChoice[]
  controls: OnlineControls
  close: () => void
}) {
  const [selected, select] = useState('')
  const valid = choices.some(w => w.id === selected)
  return (
    <KitCard data-online-import="">
      <form className="space-y-2" onSubmit={async event => {
        event.preventDefault()
        if (!valid || controls.busy) return
        if (await controls.send({ type: 'import', localId: selected, visibility: 'private' })) close()
      }}>
        <KitSelectField label="Import local world" value={valid ? selected : ''} disabled={controls.busy}
          onChange={e => select(e.target.value)} hint="Creates a private online copy. Local changes stay on this PC.">
          <option value="">{choices.length ? 'Choose a local world' : 'No local worlds to import'}</option>
          {choices.map(w => <option key={w.id} value={w.id}>{w.icon} {w.name}</option>)}
        </KitSelectField>
        <div className="flex flex-wrap gap-2">
          <KitButton variant="primary" type="submit" disabled={!valid || controls.busy}>Import as private</KitButton>
          <KitButton onClick={close} disabled={controls.busy}>Cancel</KitButton>
        </div>
      </form>
    </KitCard>
  )
}
