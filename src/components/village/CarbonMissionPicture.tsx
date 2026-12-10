'use client'
import { useEffect, useState } from 'react'

const coverUrl = (name: string) => `/api/village/missions/picture?kind=carbon&name=${encodeURIComponent(name)}`

export function carbonCoverCandidates(file: string, picture = '') {
  const generated = file.replace(/\.md$/i, '') + '.png'
  return [...new Set([picture.trim(), generated].filter(Boolean))].map(full => ({
    full,
    // A WebP override must not borrow a generated PNG's same-stem JPEG.
    preview: /\.png$/i.test(full) ? full.replace(/\.png$/i, '.jpg') : /\.jpe?g$/i.test(full) ? full : full + '.preview.jpg',
  }))
}

export function carbonCoverPicture(picture: string, markdown: string) {
  const head = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/, 1)[0]
  return picture.trim() || /^picture:[ \t]*([^\n]+)$/im.exec(head)?.[1]?.trim() || ''
}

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
  return <a data-mindcraft="mission-cover" href={url(candidate.full)} target="_blank" rel="noreferrer" aria-label="Open full mission cover" className="block shrink-0">
    {state.missingPreview ? <span>Open mission picture</span> : <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={candidate.preview} src={url(candidate.preview)} alt="" className="max-h-56 w-full rounded object-cover" onError={() => {
        const failed = (masterExists: boolean) => setState(current => current.index !== index ? current : masterExists ? { index, missingPreview: true } : { index: index + 1, missingPreview: false })
        // Keep an explicit master even if its small preview is absent, without downloading the PNG.
        if (picture && candidate.full === picture && candidate.full !== candidate.preview) void fetch(url(candidate.full), { method: 'HEAD', cache: 'no-store' }).then(response => failed(response.ok), () => failed(false))
        else failed(false)
      }} />
    </>}
  </a>
}

/** Existing local cover only. Reading a mission never requests image generation. */
export function CarbonMissionPicture({ file, picture = '', markdown = '' }: { file: string; picture?: string; markdown?: string }) {
  const named = carbonCoverPicture(picture, markdown)
  return <Picture key={file + ':' + named} file={file} picture={named} />
}
