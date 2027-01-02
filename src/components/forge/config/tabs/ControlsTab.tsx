'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// CONTROLS TAB — the real controls menu (the owner, 29 Nov: "real games need a real controls menu where you could set
// up your hotkeys"). Every action with its key today, grouped; the ones whose handlers ask the controls table
// (src/lib/controls/keybindings.ts) can be changed here, with a reset and the conflicts named; the rest are listed as
// they are and say so. Per device: keyboard and mouse, touch. Plus the mouse sensitivity and the move speed.
// ═══════════════════════════════════════════════════════════════════════════════

import { useContext, useEffect, useState } from 'react'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { KitButton, KitCard, KitChip, KitSlider, KitTabs, KitToggle } from '@/components/ui-kit'
import {
  CONTROL_GROUPS,
  FIXED_CONTROLS,
  REBINDABLE,
  TOUCH_CONTROLS,
  conflictsFor,
  keyLabel,
  reservedReason,
  resetAllControls,
  resetControl,
  setControlCode,
  type ControlId,
} from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'

const MODIFIER_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'])

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[28px] items-center justify-center rounded border border-current/40 bg-black/30 px-1.5 py-0.5 font-mono text-[12px] font-bold leading-none" style={{ borderColor: 'currentColor' }}>
      {children}
    </kbd>
  )
}

function KeyboardControls() {
  const codes = useControlCodes()
  const [capturing, setCapturing] = useState<ControlId | null>(null)
  const [warning, setWarning] = useState<{ id: ControlId; text: string } | null>(null)

  // Waiting for a key: the next key press (not a modifier alone) becomes the action's key.
  useEffect(() => {
    if (!capturing) return
    const onKey = (event: KeyboardEvent) => {
      if (MODIFIER_CODES.has(event.code)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.code === 'Escape') { setCapturing(null); return }
      // Keys the fixed controls and typing need (Esc, Enter, Tab, Backspace, the arrows...) are refused, so nobody
      // breaks their own walking or typing. A key another action had is moved, and the line says which.
      const hits = conflictsFor(capturing, event.code)
      const result = setControlCode(capturing, event.code)
      const key = keyLabel(event.code)
      const lines = !result.ok
        ? [reservedReason(event.code) ?? `${key} can't be used`]
        : [
            ...(result.moved.length ? [`${key} moved here: ${result.moved.join(', ')} now ${result.moved.length > 1 ? 'have' : 'has'} no key (Change or Reset it)`] : []),
            ...(hits.length ? [`${key} also does: ${hits.join('; ')}`] : []),
          ]
      setWarning(lines.length ? { id: capturing, text: lines.join('. ') } : null)
      setCapturing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing])

  const changed = (Object.keys(REBINDABLE) as ControlId[]).some(id => codes[id] !== REBINDABLE[id].code)

  return (
    <div className="space-y-3" data-controls-keyboard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="kit-hint !mt-0">Press Change, then the key you want. The mouse, Esc, Enter and the Ctrl keys stay as they are.</p>
        <KitButton onClick={() => { resetAllControls(); setWarning(null) }} disabled={!changed} data-controls-reset-all>Reset all</KitButton>
      </div>
      {CONTROL_GROUPS.map(group => {
        const rebindable = (Object.keys(REBINDABLE) as ControlId[]).filter(id => REBINDABLE[id].group === group.id)
        const fixed = FIXED_CONTROLS.filter(c => c.group === group.id)
        if (!rebindable.length && !fixed.length) return null
        return (
          <KitCard key={group.id} title={group.label} data-controls-group={group.id}>
            <div className="flex flex-col">
              {rebindable.map(id => {
                const isDefault = codes[id] === REBINDABLE[id].code
                return (
                  <div key={id} className="py-1" data-control={id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-[13px]">{REBINDABLE[id].label}</span>
                      {capturing === id
                        ? <span className="kit-label !mb-0 animate-pulse">Press a key… (Esc cancels)</span>
                        : (
                          <span className="flex items-center gap-1">
                            <Kbd>{keyLabel(codes[id])}</Kbd>
                            {(REBINDABLE[id].alt ?? []).filter(code => code !== codes[id]).map(code => (
                              <span key={code} className="opacity-70" title="Also does it (not changeable)"><Kbd>{keyLabel(code)}</Kbd></span>
                            ))}
                          </span>
                        )}
                      <KitChip pressed={capturing === id} onClick={() => { setWarning(null); setCapturing(capturing === id ? null : id) }}>{capturing === id ? 'Cancel' : 'Change'}</KitChip>
                      <KitChip onClick={() => { resetControl(id); if (warning?.id === id) setWarning(null) }} disabled={isDefault} title={`Back to ${keyLabel(REBINDABLE[id].code!)}`}>Reset</KitChip>
                    </div>
                    {warning?.id === id && <div className="kit-hint mt-0.5" role="status" style={{ color: '#ffcf7a', opacity: 1 }}>{warning.text}</div>}
                  </div>
                )
              })}
              {fixed.map(c => (
                <div key={c.id} className="flex items-center gap-2 py-1 opacity-80" data-control={c.id} data-control-fixed>
                  <span className="min-w-[38%] flex-1 text-[13px]">{c.label}</span>
                  <span className="max-w-[55%] text-right text-[12px] font-bold">{c.fixed}</span>
                  <span className="kit-label !mb-0" title="Not changeable yet">fixed</span>
                </div>
              ))}
            </div>
          </KitCard>
        )
      })}
    </div>
  )
}

function TouchControls() {
  return (
    <KitCard title="On a phone or tablet" data-controls-touch>
      <div className="flex flex-col">
        {TOUCH_CONTROLS.map(c => (
          <div key={c.label} className="flex flex-wrap items-center gap-2 py-1">
            <span className="min-w-0 flex-1 text-[13px]">{c.label}</span>
            <span className="text-[12px] font-bold">{c.how}</span>
          </div>
        ))}
      </div>
    </KitCard>
  )
}

export function ControlsTab() {
  const { settings, updateSetting } = useContext(SettingsContext)
  const [device, setDevice] = useState<'keyboard' | 'touch'>('keyboard')

  return (
    <div className="space-y-3" data-settings-controls>
      <KitCard title="Mouse and movement">
        <KitSlider label="Mouse sensitivity" value={Math.round(settings.mouseSensitivity * 10)} min={1} max={20} onChange={v => updateSetting('mouseSensitivity', v / 10)} format={v => `${(v / 10).toFixed(1)}x`} />
        <KitSlider label="Move speed" value={settings.moveSpeed} min={1} max={20} onChange={v => updateSetting('moveSpeed', v)} />
        <KitToggle
          data-setting-return-after-fall=""
          label="Return to safe ground if I fall out of the world"
          checked={settings.returnAfterFall !== false}
          onChange={next => updateSetting('returnAfterFall', next)}
        />
        <KitToggle
          data-setting-combat-lock-on=""
          checked={settings.combatLockOn === true}
          onChange={next => updateSetting('combatLockOn', next)}
          label="Lock on to the aim in combat"
          hint="Holding a combat spell, your body faces where you aim and walks sideways and backwards. Off: you move and turn the same as without a spell."
        />
      </KitCard>
      <KitCard title="On screen">
        <KitToggle
          data-setting-show-key-hints=""
          checked={settings.showKeyHints === true}
          onChange={next => updateSetting('showKeyHints', next)}
          label="Show keyboard shortcuts"
          hint="The key list at the top right (Talk, Jump, Run, Camera...). Off keeps the screen clean, for recording."
        />
        <KitToggle
          data-setting-arrows-on-select=""
          checked={settings.arrowsOnSelect === true}
          onChange={next => updateSetting('arrowsOnSelect', next)}
          label="The old arrows"
          hint="Off: a click shows a thin outline, and G grabs the thing. On: a click brings the ring and the arrows (R, T, Y), and a double click opens its fields."
        />
      </KitCard>
      <KitTabs tabs={[{ id: 'keyboard', label: 'Keyboard and mouse' }, { id: 'touch', label: 'Touch' }]} active={device} onChange={setDevice} />
      {device === 'keyboard' ? <KeyboardControls /> : <TouchControls />}
    </div>
  )
}
