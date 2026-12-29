// Breadcrumbs for the folder browser (FolderBrowser.tsx): client-safe, no node imports.

/** Breadcrumb pieces of a Windows or POSIX path, each with the path up to it. */
export function pathCrumbs(dir: string): Array<{ label: string; path: string }> {
  if (!dir) return []
  const windows = /^[a-zA-Z]:[\\/]/.test(dir) || dir.includes('\\')
  const sep = windows ? '\\' : '/'
  const parts = dir.split(/[\\/]+/).filter(Boolean)
  const crumbs: Array<{ label: string; path: string }> = []
  let acc = windows ? '' : '/'
  if (!windows) crumbs.push({ label: '/', path: '/' })
  parts.forEach((part, index) => {
    acc = windows ? (index === 0 ? `${part}${sep}` : `${acc}${acc.endsWith(sep) ? '' : sep}${part}`) : `${acc}${acc.endsWith('/') ? '' : '/'}${part}`
    crumbs.push({ label: part, path: acc })
  })
  return crumbs
}

/** A path as somebody pastes it: the quotes Windows puts around "Copy as path" are gone, and a bare drive is its root. */
export function pastedPath(text: string): string {
  const t = text.trim().replace(/^(["'])(.*)\1$/, '$2').trim()
  return /^[a-zA-Z]:$/.test(t) ? `${t}\\` : t
}

/** Starts at a drive, a network share or /, so it means the same folder wherever it is read. */
export const isWholePath = (dir: string): boolean => /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(dir)

/** Why this is no name for a new folder, or null when it is one. */
export function folderNameProblem(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Give it a name.'
  if (/[\\/:*?"<>|]/.test(n) || /[\x00-\x1f]/.test(n)) return 'A folder name has none of \\ / : * ? " < > |'
  if (/^\.+$/.test(n) || n.endsWith('.')) return 'A folder name does not end in a dot.'
  return null
}

/** The folder `name` inside `dir`, with the slashes `dir` uses. */
export function folderInside(dir: string, name: string): string {
  const sep = /^[a-zA-Z]:[\\/]/.test(dir) || dir.includes('\\') ? '\\' : '/'
  return `${dir.replace(/[\\/]+$/, '')}${sep}${name.trim()}`
}
