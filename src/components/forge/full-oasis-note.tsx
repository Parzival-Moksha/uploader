'use client'

// The one message for everything greyed on the deployed Oasis (the owner, 28 Nov: "way more useful than saying it's
// not available... flash 'tell your agent: download or clone' and then the repo name"). A kit dialog: big enough to
// read on a phone, it stays until closed, and Copy puts the sentence for the coding agent on the clipboard.
// Any greyed thing on the deployed Oasis (spells, agents, the browser window, uploads) calls showFullOasisNote.

import { kitAlert, kitConfirm } from '@/components/ui-kit'

export const FULL_OASIS_AGENT_SENTENCE = 'install the Oasis from github.com/Parzival-Moksha/uploader'

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* below */ }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch { return false }
}

export async function showFullOasisNote(what?: string): Promise<void> {
  const copy = await kitConfirm({
    title: what ? `${what}: not in this version` : 'Not in this version',
    body: (
      <span className="block text-[16px] leading-relaxed" data-full-oasis-note>
        Not in this version of the Oasis. The full one runs on your own computer: tell your coding agent{' '}
        <b className="select-all">&lsquo;{FULL_OASIS_AGENT_SENTENCE}&rsquo;</b>.
      </span>
    ),
    confirm: 'Copy the sentence',
    cancel: 'Close',
  })
  if (!copy) return
  const ok = await copyText(FULL_OASIS_AGENT_SENTENCE)
  await kitAlert({
    title: ok ? 'Copied' : 'Copy it by hand',
    body: <span className="block text-[16px] leading-relaxed"><b className="select-all">{FULL_OASIS_AGENT_SENTENCE}</b>{ok ? ': paste it to your coding agent.' : ''}</span>,
  })
}
