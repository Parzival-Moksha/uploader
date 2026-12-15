'use client'
import { useEffect, useState } from 'react'
import { openVillageImages } from './village-actions'

import { carbonCoverCandidates, carbonCoverPicture, carbonCoverUrl as coverUrl } from '@/lib/village/carbon-cover'

export async function resolveCarbonCoverIndex(file: string, picture: string, exists: (name: string) => Promise<boolean>) {
  if (!picture.trim()) return 0
  try { if (await exists(picture.trim())) return 0 } catch { /* use the generated candidate */ }
  return carbonCoverCandidates(file, picture)[0]?.full === picture.trim() ? 1 : 0
}

function Picture({ file, picture }: { file: string; picture: string }) {
  const [state, setState] = useState({ index: 0, missingPreview: false })
  const [checked, setChecked] = useState(!picture)
  useEffect(() => {
    if (!picture) return
    let active = true
    const controller = new AbortController()
    void resolveCarbonCoverIndex(file, picture, name => fetch(coverUrl(name), { method: 'HEAD', cache: 'no-store', signal: controller.signal }).then(response => response.ok)).then(index => {
      if (active) { setState({ index, missingPreview: false }); setChecked(true) }
    })
    return () => { active = false; controller.abort() }
  }, [file, picture])
  const index = state.index
  const candidate = carbonCoverCandidates(file, picture)[index]
  if (!checked || !candidate) return null
  const url = coverUrl
  return <button type="button" data-mindcraft="mission-cover" onClick={() => openVillageImages([{ url: url(candidate.full), name: candidate.full }], 0)} aria-label="Open full mission cover" className="block w-full shrink-0 text-left">
    {state.missingPreview ? <span>Open mission picture</span> : <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={candidate.preview} src={url(candidate.preview)} alt="" className="max-h-56 w-full rounded object-cover" onError={() => {
        const failed = (masterExists: boolean) => setState(current => current.index !== index ? current : masterExists ? { index, missingPreview: true } : { index: index + 1, missingPreview: false })
        // Keep an explicit master even if its small preview is absent, without downloading the PNG.
        if (picture && candidate.full === picture && candidate.full !== candidate.preview) void fetch(url(candidate.full), { method: 'HEAD', cache: 'no-store' }).then(response => failed(response.ok), () => failed(false))
        else failed(false)
      }} />
    </>}
  </button>
}

/** Existing local cover only. Reading a mission never requests image generation. */
export function CarbonMissionPicture({ file, picture = '', markdown = '' }: { file: string; picture?: string; markdown?: string }) {
  const named = carbonCoverPicture(picture, markdown)
  return <Picture key={file + ':' + named} file={file} picture={named} />
}
