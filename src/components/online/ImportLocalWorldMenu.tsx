'use client'

import { useEffect, useMemo, useState } from 'react'
import { KitButton, KitCard, KitChip, KitTextField, useKitStyle } from '@/components/ui-kit'
import { WorldThumbnail } from '@/components/forge/WorldCard'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import type { OnlineSpeak, OnlineVoice } from '@/lib/collab/collab-online-types'
import { asChosen, type ChosenCopy, copiesToGoOnWith, onlineWorldIdsForLocal, stillAsChosen, unansweredImportOf } from '@/lib/collab/online-world-upload'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { ModelChoice, useModelChoice } from './ModelChoice'
import { OnlineWorldProgress } from './OnlineWorldProgress'
import { OnlineWorldSettingsFields } from './OnlineWorldSettings'
import { cleanText, passwordHint, roomPassword } from './online-forms'
import type { OnlineControls, OnlineWorld, Visibility, WorldOptions } from './online-ui'

export type LocalChoice = Pick<WorldMeta, 'id' | 'name' | 'icon' | 'thumbnailUrl'>

/**
 * Self-contained "Put a local world online" sheet.
 * Keeps its primary action bar pinned to the bottom so it works cleanly inside any World menu layout
 * (whether the parent scrolls around it or constrains its height as a flex column).
 */
export function ImportLocalWorldMenu({
  choices,
  worlds = [],
  activeRoomWorldId,
  voiceRule,
  controls,
  close,
  first = '',
  initialPickerOpen,
}: {
  choices: readonly LocalChoice[]
  /** Owned/known online worlds, used to offer "Go to the online copy" first when already put online. */
  worlds?: readonly OnlineWorld[]
  /** Online world the player is already standing in, if any. */
  activeRoomWorldId?: string | null
  /** The server has a voice rule apart from text chat. */
  voiceRule: boolean
  /** The world already chosen when it opens. */
  first?: string
  /** Optional override to start with the thumbnail picker expanded (e.g. visual tests). */
  initialPickerOpen?: boolean
  controls: OnlineControls
  close: () => void
}) {
  const kit = useKitStyle()
  const [viewer, setViewer] = useState(getViewerUserIdClient)
  useEffect(() => {
    const sync = () => setViewer(getViewerUserIdClient())
    window.addEventListener(VIEWER_IDENTITY_EVENT, sync)
    sync()
    return () => window.removeEventListener(VIEWER_IDENTITY_EVENT, sync)
  }, [])

  const initialPicked = choices.find(w => w.id === first)
  const [selected, select] = useState(initialPicked ? initialPicked.id : '')
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen ?? (!initialPicked && choices.length > 0))
  const [search, setSearch] = useState('')
  const [name, setName] = useState(cleanText(initialPicked?.name ?? '', 64))
  const [nameEdited, setNameEdited] = useState(false)
  const [visibility, setVisibility] = useState<Visibility>('private')
  const [anyoneCanEdit, setEdit] = useState(false)
  const [pvpEnabled, setPvp] = useState(false)
  const [speak, setSpeak] = useState<OnlineSpeak>('everyone')
  const [voice, setVoice] = useState<OnlineVoice>('installed')
  const [visitorVoice, setVisitorVoice] = useState(false)
  const [passwordInvalid, markPasswordInvalid] = useState(false)
  const [passwordHintText, setPasswordHintText] = useState(passwordHint(''))
  const [cloning, setCloning] = useState<{ name: string; icon: string; totalModels: number } | null>(null)

  const picked = choices.find(w => w.id === selected)
  const valid = Boolean(picked)
  const { models, chosen, tick } = useModelChoice(controls, 'localId', valid ? selected : '')
  const activeClone = cloning !== null
  const cleanName = cleanText(name, 64).trim()

  const filteredChoices = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return choices
    return choices.filter(w => w.name.toLowerCase().includes(q))
  }, [choices, search])

  const existingCopies = useMemo(() => {
    if (!valid || !worlds.length) return []
    const ids = onlineWorldIdsForLocal(selected)
    if (!ids.length) return []
    const byId = new Map(worlds.filter(w => w.owned).map(w => [w.id, w]))
    return ids.map(id => byId.get(id)).filter((w): w is OnlineWorld => Boolean(w))
  }, [valid, selected, worlds])
  // Its own copy this page goes on with by itself. One of another tab, or that was changed since, only when the owner says so.
  const { goOn: begun, ask: maybe } = valid ? copiesToGoOnWith(selected, unansweredImportOf(selected), worlds.filter(w => w.owned)) : { goOn: null, ask: [] as OnlineWorld[] }
  const [said, say] = useState<'' | 'new' | ChosenCopy>('')
  const chosenCopy = said && said !== 'new' ? maybe.find(w => w.id === said.id) : undefined
  // Another browser saved since: the choice was about another state. It is sent all the same, and the press says so and does nothing.
  const moved = said && said !== 'new' && chosenCopy && !stillAsChosen(said, chosenCopy) ? chosenCopy : undefined
  const existingOnline = begun || maybe.length ? null : existingCopies[0] ?? null

  function handleSelectLocal(nextId: string) {
    select(nextId)
    say('') // the answer was about the world before
    setPickerOpen(false)
    setSearch('')
    if (!nameEdited) {
      const nextPicked = choices.find(w => w.id === nextId)
      setName(cleanText(nextPicked?.name ?? '', 64))
    }
  }

  return (
    <section className="online-section online-import-sheet" data-online-import="" data-kit-style={kit}>
      <form autoComplete="off" className="online-import-form" onSubmit={async event => {
        event.preventDefault()
        if (!picked || !cleanName || !models || controls.busy || activeClone) return
        const field = event.currentTarget.querySelector<HTMLInputElement>('input[type=password]')
        const normalizedPassword = field ? roomPassword(field.value) : ''
        if (normalizedPassword === null) {
          markPasswordInvalid(true)
          field?.focus()
          return
        }
        const options: WorldOptions = {
          name: cleanName,
          visibility,
          anyoneCanEdit,
          pvpEnabled,
          speak,
          ...(voiceRule ? { voice, visitorVoice: voice === 'everyone' } : { visitorVoice }),
        }
        setCloning({
          name: cleanName,
          icon: cleanText(picked.icon || '🌍', 4),
          totalModels: chosen.length,
        })
        say('') // used up by this press: the next one asks again
        try {
          const ok = await controls.send({
            type: 'import',
            localId: selected,
            options,
            ...(normalizedPassword ? { password: normalizedPassword } : {}),
            models: chosen,
            ...(said && (said !== 'new' || maybe.length) ? { copy: said } : {}),
          })
          if (ok) {
            if (field) field.value = ''
            close()
          } else {
            setCloning(null)
          }
        } catch {
          setCloning(null)
        }
      }}>
        <div className="online-import-body space-y-3">
          <div className="space-y-1">
            <h3 className="kit-label">Put a local world online</h3>
            <p className="online-description" data-online-copy-note="">
              This makes an online copy. Later changes on this PC stay on this PC.
            </p>
          </div>

          {begun && (
            <KitCard className="space-y-1" data-online-unfinished-copy={begun.id}>
              <div className="kit-label !mb-0.5">Not finished yet</div>
              <p className="online-description">
                The last try stopped half way. “Put online” goes on with that copy of “{cleanText(begun.name, 64)}”: the world as it was then.
                To send it as it is now, delete that copy first.
              </p>
            </KitCard>
          )}

          {maybe.length > 0 && (
            <KitCard className="space-y-2" data-online-which-copy="">
              <div className="kit-label !mb-0.5">Which one is the copy?</div>
              <p className="online-description">
                An earlier try is not finished, or another tab is still at it. {maybe.length === 1 ? 'This world may be its copy' : 'One of these worlds may be its copy'}: it holds the world as it was then. Only the one you choose is changed.
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Which one is the copy?">
                {maybe.map(w => (
                  <KitChip key={w.id} type="button" pressed={chosenCopy === w && !moved} disabled={controls.busy || activeClone} data-online-copy-choice={w.id} onClick={() => say(asChosen(w))}>
                    “{cleanText(w.name, 64)}”{w.madeAt ? `, made ${new Date(w.madeAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                  </KitChip>
                ))}
                <KitChip type="button" pressed={said === 'new'} disabled={controls.busy || activeClone} data-online-copy-choice="new" onClick={() => say('new')}>
                  {maybe.length === 1 ? 'Not this one' : 'None of these'}: make a new copy
                </KitChip>
              </div>
              {moved && (
                <p role="status" className="online-description" data-online-copy-moved="">
                  “{cleanText(moved.name, 64)}” was changed in another window after you chose it: it is {moved.visibility === 'public' ? 'Public' : moved.visibility === 'private' ? 'Private' : 'With link'} now. Choose again.
                </p>
              )}
            </KitCard>
          )}

          {existingOnline && (
            <KitCard className="space-y-2" data-online-existing-copy={existingOnline.id}>
              <div className="online-row">
                <div className="min-w-0" style={{ flex: '1 1 200px' }}>
                  <div className="kit-label !mb-0.5">Already online</div>
                  <div className="online-description">
                    “{cleanText(existingOnline.name, 64)}” is already online
                    {existingCopies.length > 1 ? ` (latest of ${existingCopies.length} copies)` : ''}.
                  </div>
                </div>
                {existingOnline.id === activeRoomWorldId ? (
                  <span className="kit-hint">You are here</span>
                ) : (
                  <KitButton
                    variant="primary"
                    type="button"
                    className="online-import-wide-btn"
                    disabled={controls.busy || activeClone}
                    data-online-go-copy={existingOnline.id}
                    onClick={async () => {
                      if (controls.busy || activeClone) return
                      const ok = await controls.send({ type: 'enter', id: existingOnline.id })
                      if (ok) close()
                    }}
                  >
                    Go to the online copy
                  </KitButton>
                )}
              </div>
              <p className="kit-hint">Or set up another online copy below.</p>
            </KitCard>
          )}

          <fieldset disabled={controls.busy || activeClone} className="min-w-0 space-y-3">
            <div className="space-y-2" data-online-local-picker="">
              <div className="online-row">
                <span className="kit-label !mb-0">Local world</span>
                {choices.length > 1 && (
                  <KitChip
                    type="button"
                    pressed={pickerOpen}
                    disabled={controls.busy || activeClone}
                    data-online-picker-toggle=""
                    onClick={() => setPickerOpen(v => !v)}
                  >
                    {pickerOpen ? 'Hide list' : 'Change world'}
                  </KitChip>
                )}
              </div>

              {picked ? (
                <div className="kit-card online-picked-card" data-kit-style={kit} data-online-picked-world={picked.id}>
                  <WorldThumbnail
                    id={picked.id}
                    icon={cleanText(picked.icon || '🌍', 8)}
                    thumbnailUrl={picked.thumbnailUrl}
                    hosted={false}
                    viewer={viewer}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="world-card-title" title={picked.name}>{cleanText(picked.name, 64)}</div>
                    <div className="kit-hint">Chosen world to copy online</div>
                  </div>
                </div>
              ) : (
                <p className="kit-hint">
                  {choices.length ? 'Choose a local world below.' : 'No local worlds to put online.'}
                </p>
              )}

              {pickerOpen && choices.length > 0 && (
                <div className="space-y-2" data-online-world-picker="">
                  <KitTextField
                    label="Search local worlds"
                    placeholder="Search worlds…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    disabled={controls.busy || activeClone}
                    data-online-world-search=""
                  />
                  {filteredChoices.length === 0 ? (
                    <p className="kit-hint">No local worlds match “{cleanText(search, 40)}”.</p>
                  ) : (
                    <div className="online-picker-grid" role="listbox" aria-label="Local worlds">
                      {filteredChoices.map(w => {
                        const isPicked = w.id === selected
                        return (
                          <button
                            key={w.id}
                            type="button"
                            role="option"
                            aria-selected={isPicked}
                            className="kit-card online-picker-item"
                            data-kit-style={kit}
                            data-online-pick-world={w.id}
                            data-picked={isPicked ? '1' : undefined}
                            disabled={controls.busy || activeClone}
                            onClick={() => handleSelectLocal(w.id)}
                          >
                            <WorldThumbnail
                              id={w.id}
                              icon={cleanText(w.icon || '🌍', 8)}
                              thumbnailUrl={w.thumbnailUrl}
                              hosted={false}
                              viewer={viewer}
                            />
                            <span className="online-picker-name" title={w.name}>{cleanText(w.name, 64)}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <OnlineWorldSettingsFields
              name={name}
              onNameChange={next => { setName(next); setNameEdited(true) }}
              visibility={visibility}
              onVisibilityChange={setVisibility}
              anyoneCanEdit={anyoneCanEdit}
              onAnyoneCanEditChange={setEdit}
              pvpEnabled={pvpEnabled}
              onPvpEnabledChange={setPvp}
              speak={speak}
              onSpeakChange={setSpeak}
              voice={voiceRule ? voice : undefined}
              onVoiceChange={setVoice}
              visitorVoice={visitorVoice}
              onVisitorVoiceChange={setVisitorVoice}
              passwordInvalid={passwordInvalid}
              passwordHintText={passwordHintText}
              onPasswordChange={raw => { markPasswordInvalid(false); setPasswordHintText(passwordHint(raw)) }}
            />

            {valid && <ModelChoice models={models} tick={tick} disabled={controls.busy || activeClone} collapsible />}

            {cloning && (
              <OnlineWorldProgress
                title={`Putting ${cloning.name} online…`}
                icon={cloning.icon}
                message={controls.message}
                kind="clone"
                totalModels={cloning.totalModels}
              />
            )}
          </fieldset>
        </div>

        <div className="online-import-footer" data-online-import-footer="" data-kit-style={kit}>
          <KitButton
            variant="primary"
            type="submit"
            className="online-import-wide-btn"
            disabled={!valid || !cleanName || !models || controls.busy || activeClone}
            data-online-import-submit=""
          >
            {activeClone ? 'Putting online…' : 'Put online and go there'}
          </KitButton>
          <KitChip className="online-link shrink-0" onClick={close} disabled={controls.busy || activeClone} data-online-import-cancel="">
            Cancel
          </KitChip>
        </div>
      </form>
    </section>
  )
}
