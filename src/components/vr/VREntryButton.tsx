'use client'

// The desktop's Enter VR button, in the Forged kit (the owner, 14 Dec: "super basic, not like a game at all, like a cheap
// HTML module"). Collapsed: a small gold plate with a headset drawn in line and the title in the kit's serif caps; open: a
// kit panel (title, headset, close) with the gold Enter VR plate and the small chips for the microphone, the check and the
// picture setting. The kit draws it in every menu style and gives the hover glow. Moved here out of OasisVR.tsx unchanged
// in what it does (same hooks, same texts, same data-oasis-vr-entry hook).

import { useEffect, useState } from 'react'
import { useOasisVR, vrBrowserCanUseHeadset } from '@/lib/vr-state'
import { takeVrReenter } from '@/lib/vr-reenter'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { openMicrophone } from '@/lib/voice/mic-device'
import { setGraphicsPref } from '@/lib/graphics-prefs'
import { vrNextPicture, vrPictureLabel } from '@/lib/vr-perf'
import { useSavedGraphicsPrefs } from '@/lib/use-graphics-prefs'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { isStandaloneQuestUserAgent, useQuestLiteActive } from '@/lib/quest-lite'
import { useOasisStore } from '@/store/oasisStore'
import { KitButton, KitChip, KitPanel } from '@/components/ui-kit'
import { QuestOneTapCard, resolveQuestOneTapStage } from './QuestOneTapCard'

/** A headset in line: the visor with its nose notch and the two straps. Takes the colour of the text around it. */
export function VRHeadsetIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', filter: 'drop-shadow(0 1px 0 rgba(0,0,0,0.7))' }}>
      <path d="M4.5 8.5a2.5 2.5 0 0 1 2.5-2.5h10a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-2.6l-1.3-2.2h-3.2L9.6 17H7a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M4.5 10H2.5v3h2M19.5 10h2v3h-2" />
      <circle cx="8.6" cy="11.4" r="1.15" />
      <circle cx="15.4" cy="11.4" r="1.15" />
    </svg>
  )
}

/** Outside Canvas: a user gesture is required to start an immersive session. */
export function VREntryButton() {
  const vr = useOasisVR()
  const hosted = useIsHostedOasis()
  const graphics = useSavedGraphicsPrefs()
  const questLiteActive = useQuestLiteActive()
  const worldReady = useOasisStore(s => s._worldReady)
  const [busy, setBusy] = useState(false)
  const [micMessage, setMicMessage] = useState('')
  const [browserEligible, setBrowserEligible] = useState(true)
  const [isQuestBrowser, setIsQuestBrowser] = useState(false)
  const [oneTapDismissed, setOneTapDismissed] = useState(false)
  const [enteredOnce, setEnteredOnce] = useState(false)
  useEffect(() => {
    setBrowserEligible(vrBrowserCanUseHeadset({ userAgent: navigator.userAgent, mobile: isProbablyMobileDevice() }))
    setIsQuestBrowser(isStandaloneQuestUserAgent(navigator.userAgent))
  }, [])
  useEffect(() => {
    if (vr.active) setEnteredOnce(true)
  }, [vr.active])
  // On load only a small button (the owner, 28 Nov: no popup); the play-area line and the real start come after it.
  const [open, setOpen] = useState(false)
  // After an Upgrade pressed in VR the panel opens at once with a big Enter VR: one press and he is back in.
  const [back, setBack] = useState(false)
  useEffect(() => { if (takeVrReenter()) { setBack(true); setOpen(true) } }, [])
  // In the headset the page behind is blank: a small kit card with one Exit VR press, so he never has to put the goggles
  // back on just to leave (the owner, 14 Dec). DOM only, no canvas work.
  if (vr.active) {
    return (
      <KitPanel data-oasis-vr-active title="In VR" icon={<span className="inline-flex"><VRHeadsetIcon size={20} /></span>}
        className="pointer-events-auto w-64 max-w-full">
        <p className="kit-hint mb-2 text-xs">You are in the headset. Press here to come back to this screen.</p>
        <KitButton type="button" variant="primary" disabled={!vr.exit} data-oasis-vr-exit
          className="inline-flex w-full items-center justify-center gap-2"
          onClick={() => { void vr.exit?.() }}><VRHeadsetIcon size={18} />Exit VR</KitButton>
      </KitPanel>
    )
  }
  if (!browserEligible || (hosted && !vr.available)) return null
  const oneTapStage = resolveQuestOneTapStage({
    isQuestBrowser,
    vrActive: vr.active,
    vrAvailable: vr.available,
    enterBound: Boolean(vr.enter),
    worldReady,
    dismissed: oneTapDismissed,
    enteredOnce,
  })
  if (oneTapStage !== 'hidden' && !open) {
    return (
      <QuestOneTapCard
        stage={oneTapStage}
        busy={busy}
        message={vr.message}
        vrSharpness={graphics.vrSharpness}
        questLiteActive={questLiteActive}
        icon={<VRHeadsetIcon size={22} />}
        onEnter={() => {
          if (!vr.enter) return
          setBack(false)
          setBusy(true)
          // Synchronous call on trusted tap — zero awaited work before navigator.xr.requestSession.
          void vr.enter().finally(() => setBusy(false))
        }}
        onStay={() => setOneTapDismissed(true)}
      />
    )
  }
  if (!open) {
    return (
      <KitButton type="button" variant={vr.available ? 'primary' : 'plain'} data-oasis-vr-entry onClick={() => setOpen(true)}
        title={vr.available ? 'Put on your headset and step into this world' : 'VR: check your headset'}
        className="pointer-events-auto inline-flex items-center gap-1.5 !px-3.5 !py-[7px] !text-[11px]">
        <VRHeadsetIcon size={19} />{vr.available ? 'Enter VR' : 'VR'}
      </KitButton>
    )
  }
  return (
    <KitPanel data-oasis-vr-entry title="Enter VR" icon={<span className="inline-flex"><VRHeadsetIcon size={20} /></span>} onClose={() => { setOpen(false); setBack(false) }}
      className="pointer-events-auto max-h-[calc(100dvh-1rem)] w-80 max-w-full overflow-y-auto">
      {back && <p className="kit-hint mb-2 text-sm font-semibold">New version loaded. One press and you are back in VR.</p>}
      {vr.available && (
        <>
          <KitButton type="button" variant="primary" disabled={busy || vr.checking || !vr.enter}
            className={back ? 'inline-flex w-full items-center justify-center gap-2 !py-4 !text-lg' : 'inline-flex w-full items-center justify-center gap-2'}
            onClick={() => {
              if (!vr.enter) return
              setBack(false)
              setBusy(true)
              void vr.enter().finally(() => setBusy(false))
            }}><VRHeadsetIcon size={back ? 26 : 18} />{busy ? 'Starting VR…' : 'Enter VR'}</KitButton>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {!hosted && <KitChip type="button"
              onClick={() => {
                setMicMessage('Checking microphone…')
                void openMicrophone({ echoCancellation: true, noiseSuppression: true }).then(stream => {
                  stream.getTracks().forEach(track => track.stop())
                  setMicMessage('Microphone ready. You can enter VR.')
                }).catch(() => setMicMessage('Allow microphone access in the browser, and choose the Quest microphone in Oasis Sound settings.'))
              }}>Check mic</KitChip>}
            {!hosted && <KitChip type="button" disabled={vr.checking || busy || !vr.check} onClick={() => { void vr.check?.() }}>
              {vr.checking ? 'Checking…' : 'Check again'}
            </KitChip>}
            <KitChip type="button" disabled={busy}
              onClick={() => setGraphicsPref('vrSharpness', vrNextPicture(graphics.vrSharpness))}>
              Picture: {vrPictureLabel(graphics.vrSharpness)} · change
            </KitChip>
          </div>
        </>
      )}
      {!vr.available && (
        <div className="flex flex-wrap items-center gap-1.5">
          {!hosted && <KitChip type="button" disabled={vr.checking || busy || !vr.check} onClick={() => { void vr.check?.() }}>
            {vr.checking ? 'Checking…' : 'Check again'}
          </KitChip>}
          <KitChip type="button" disabled={busy}
            onClick={() => setGraphicsPref('vrSharpness', vrNextPicture(graphics.vrSharpness))}>
            Picture: {vrPictureLabel(graphics.vrSharpness)} · change
          </KitChip>
        </div>
      )}
      <p className="kit-hint mt-1.5 text-xs">Picture quality applies when you enter VR.</p>
      <p className="kit-hint mt-2 text-xs" role="status">{vr.message}</p>
      {micMessage && <p className="kit-hint mt-1 text-xs" role="status">{micMessage}</p>}
    </KitPanel>
  )
}
