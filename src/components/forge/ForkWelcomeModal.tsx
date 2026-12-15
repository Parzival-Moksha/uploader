'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// FORK WELCOME MODAL — fires once when a visitor's first mutation in a
// template world (e.g. the OpenClaw Hub lobby) forks them into their
// own private oasis. Listens for `oasis:fork-welcome` window events
// dispatched by world-persistence.ts on a successful fork.
//
// More prominent than the regular GlobalNotice toast because:
//   * the visitor LITERALLY just left the shared lobby
//   * they may have been mid-conversation with other visitors
//   * the world they're looking at is new + owned by them
// A center modal forces a pause + read before they keep playing.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useEffect, useState } from 'react'
import { KitButton, KitDialog } from '@/components/ui-kit'

interface ForkWelcomeDetail {
  forkedFromWorldId?: string
  newWorldId?: string
}

export function ForkWelcomeModal() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ForkWelcomeDetail>).detail || {}
      void detail  // future: could show name of forked-from world
      setOpen(true)
    }
    window.addEventListener('oasis:fork-welcome', handler)
    return () => window.removeEventListener('oasis:fork-welcome', handler)
  }, [])

  return (
    <KitDialog
      open={open}
      title="You forked the lobby"
      onClose={() => setOpen(false)}
      actions={<KitButton variant="primary" data-kit-autofocus onClick={() => setOpen(false)}>Let us build</KitButton>}
    >
      <div className="text-center" data-fork-welcome>
        <div className="mb-2 text-5xl">🦞</div>
        <div className="mb-2 text-lg font-black">Welcome to your own oasis</div>
        <p>
          The OpenClaw Hub is a read-only museum. Your first edit just spawned
          you a private copy. Other visitors stay in the lobby; you are the
          owner here. Build whatever you want.
        </p>
      </div>
    </KitDialog>
  )
}
