// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CONJURED AVATAR LIST HELPERS — pure validation and display-name rules
// shared by /api/avatars/list, /api/profile/avatar3d, and AvatarGallery.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

export const SAFE_CONJURED_GLB_RE = /^\/conjured\/([a-zA-Z0-9_-]+\.glb)$/
const GENERIC_RIG_NAME_RE = /^(rigged\s+(tripo|meshy)|image\s+to\s+3d(\s+animated\s+character)?)$/i

/** Validate a localPath avatar selection (gallery /avatars/... or rigged /conjured/<id>.glb, no traversal). */
export function isAllowedLocalAvatarPath(url: string): boolean {
  if (!url || url.includes('..') || url.includes('\\')) return false
  return url.startsWith('/avatars/') || SAFE_CONJURED_GLB_RE.test(url)
}

/** Derive a concise human-readable label for a rigged conjured avatar from registry metadata. */
export function conjuredAvatarDisplayName(
  item: { id?: string; displayName?: string; prompt?: string },
  parentDisplayName?: string,
): string {
  const cleanOwn = (item.displayName || '').trim()
  if (cleanOwn && !GENERIC_RIG_NAME_RE.test(cleanOwn)) return cleanOwn

  const cleanParent = (parentDisplayName || '').trim()
  if (cleanParent && !GENERIC_RIG_NAME_RE.test(cleanParent)) return cleanParent

  let text = (item.prompt || '').trim()
  text = text.replace(/^\[(Rigging|Animated|Textured|Remeshed)\]\s*/i, '').trim()

  // Skip leading anatomy/framing boilerplate sentence (e.g. "Single solo adult woman, one figure only, ... eyes. Oasis Desert Alchemist ...")
  if (/^(single\s+solo|one\s+figure|full[- ]body\s+character)/i.test(text)) {
    const dotIdx = text.indexOf('. ')
    if (dotIdx > 0 && dotIdx + 2 < text.length) {
      text = text.slice(dotIdx + 2).trim()
    }
  }

  // Trim common filler openings
  text = text
    .replace(/^(a\s+stylized|stylized|young\s+woman|young\s+man|a\s+young\s+woman|a\s+young\s+man|full[- ]body\s+photo\s+of\s+a?)\s+/i, '')
    .trim()

  // Keep the core subject clause before verbose descriptors ("with ...", "3D character...", ", ...", "in clean ...")
  const cutPatterns = [/\s+with\s+/i, /\s+3d\s+(game\s+)?(character|avatar)/i, /\s+in\s+clean\s+/i, /\s*[,:.]\s*/]
  for (const pat of cutPatterns) {
    const m = pat.exec(text)
    if (m && m.index >= 4) {
      text = text.slice(0, m.index).trim()
    }
  }

  if (!text || GENERIC_RIG_NAME_RE.test(text)) {
    const suffix = (item.id || 'avatar').slice(-4)
    return `Conjured Avatar (${suffix})`
  }

  if (text.length > 38) {
    const cut = text.slice(0, 38)
    const lastSpace = cut.lastIndexOf(' ')
    text = (lastSpace > 16 ? cut.slice(0, lastSpace) : cut).trim()
  }

  return text.charAt(0).toUpperCase() + text.slice(1)
}
