'use client'

import { useState } from 'react'
import { KitButton, KitSelectField } from '@/components/ui-kit'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import { ModelChoice, useModelChoice } from './ModelChoice'
import type { OnlineControls } from './online-ui'

export type LocalChoice = Pick<WorldMeta, 'id' | 'name' | 'icon'>

export function ImportLocalWorldMenu({ choices, controls, close, first = '' }: {
  choices: readonly LocalChoice[]
  /** The world already chosen when it opens. */
  first?: string
  controls: OnlineControls
  close: () => void
}) {
  const [selected, select] = useState(first)
  const valid = choices.some(w => w.id === selected)
  const { models, chosen, tick } = useModelChoice(controls, 'localId', valid ? selected : '')
  return (
    <section className="online-section" data-online-import="">
      <form className="space-y-2" onSubmit={async event => {
        event.preventDefault()
        if (!valid || !models || controls.busy) return
        if (await controls.send({ type: 'import', localId: selected, visibility: 'private', models: chosen })) close()
      }}>
        <KitSelectField label="Import local world" value={valid ? selected : ''} disabled={controls.busy}
          onChange={e => select(e.target.value)} hint="Creates a private online copy and sends the ticked models along. Later local changes stay on this PC.">
          <option value="">{choices.length ? 'Choose a local world' : 'No local worlds to import'}</option>
          {choices.map(w => <option key={w.id} value={w.id}>{w.icon} {w.name}</option>)}
        </KitSelectField>
        {valid && <ModelChoice models={models} tick={tick} disabled={controls.busy} />}
        <div className="flex flex-wrap gap-2">
          <KitButton variant="primary" type="submit" disabled={!valid || !models || controls.busy}>Import as private</KitButton>
          <KitButton onClick={close} disabled={controls.busy}>Cancel</KitButton>
        </div>
      </form>
    </section>
  )
}
