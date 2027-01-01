'use client'

import { useEffect, useRef, useState } from 'react'
import { KitChip, KitToggle } from '@/components/ui-kit'
import type { ListedModel } from '@/lib/collab/online-world-upload'
import { cleanText } from './online-forms'
import type { OnlineControls } from './online-ui'

const size = (bytes: number) => bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`

/** The models that would leave this PC, ticked or not. `models` is undefined while the list is read and null when it cannot be. */
export function useModelChoice(controls: OnlineControls, kind: 'localId' | 'worldId', id: string) {
  const [read, setRead] = useState<{ id: string; models: ListedModel[] | null } | null>(null)
  const list = useRef(controls.listModels)
  list.current = controls.listModels
  useEffect(() => {
    if (!id) return
    let stale = false
    setRead(null)
    const asked = list.current?.(kind === 'localId' ? { localId: id } : { worldId: id }) ?? Promise.resolve(null)
    void asked.catch(() => null).then(models => { if (!stale) setRead({ id, models }) })
    return () => { stale = true }
  }, [kind, id])
  const models = read?.id === id ? read.models : undefined
  return {
    models,
    chosen: (models ?? []).filter(m => m.chosen).map(m => m.path),
    tick: (path: string, chosen: boolean) => setRead(r => r && { ...r, models: r.models?.map(m => m.path === path ? { ...m, chosen } : m) ?? null }),
  }
}

export function ModelChoice({ models, tick, disabled, collapsible = false }: {
  models: readonly ListedModel[] | null | undefined
  tick: (path: string, chosen: boolean) => void
  disabled: boolean
  /** When true, folds the model checklist to one summary line with a "Choose" button. */
  collapsible?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (models === undefined) return <p className="kit-hint" role="status">Reading its models…</p>
  if (models === null) return <p className="kit-hint" role="alert">That world could not be read.</p>
  if (!models.length) return <p className="kit-hint">No local models to send along.</p>
  const going = models.filter(m => m.chosen)
  const bytes = going.reduce((sum, m) => sum + (m.bytes ?? 0), 0)
  const list = (
    <div className="space-y-1 overflow-y-auto" style={{ maxHeight: 220 }}>
      {models.map(m => (
        <KitToggle key={m.path} checked={m.chosen} disabled={disabled || m.missing} onChange={next => tick(m.path, next)}
          label={cleanText(m.name, 40)}
          hint={[m.missing ? 'not on this PC any more' : m.bytes ? size(m.bytes) : 'size unknown', m.copies > 1 && `${m.copies} times`, cleanText(m.path.slice(m.path.lastIndexOf('/') + 1), 60)].filter(Boolean).join(' · ')} />
      ))}
    </div>
  )
  if (collapsible) {
    const countText = going.length === 0
      ? `0 of ${models.length} models go along`
      : going.length === models.length
        ? `${going.length} ${going.length === 1 ? 'model goes' : 'models go'} along`
        : `${going.length} of ${models.length} models go along`
    const summary = bytes > 0 ? `${countText}, ${size(bytes)}` : countText
    return (
      <div className="online-section space-y-2" data-online-models="">
        <div className="online-row">
          <span className="online-description" data-online-models-summary="">{summary}</span>
          <KitChip
            type="button"
            pressed={open}
            disabled={disabled}
            data-online-models-choose=""
            onClick={() => setOpen(v => !v)}
          >
            {open ? 'Hide' : 'Choose'}
          </KitChip>
        </div>
        {open && (
          <fieldset className="space-y-1" disabled={disabled} data-online-models-list="">
            <legend className="kit-label">{going.length} of {models.length} {models.length === 1 ? 'model' : 'models'} chosen{bytes > 0 && `, ${size(bytes)}`}</legend>
            {list}
          </fieldset>
        )}
      </div>
    )
  }
  return (
    <fieldset className="space-y-1" disabled={disabled} data-online-models="">
      <legend className="kit-label">{going.length} of {models.length} {models.length === 1 ? 'model' : 'models'} will be sent{bytes > 0 && `, about ${size(bytes)}`}</legend>
      {list}
    </fieldset>
  )
}
