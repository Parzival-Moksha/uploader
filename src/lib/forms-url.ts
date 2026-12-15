// Which links the public /forms door will fetch for a stranger (Architect, 13 Dec 2026).

const MAX_URL_LENGTH = 600

/** Only docs.google.com/forms/... and forms.gle links; nothing else is ever fetched on a stranger's behalf. */
export function isPublicGoogleFormUrl(value: string): boolean {
  if (!value || value.length > MAX_URL_LENGTH) return false
  let url: URL
  try { url = new URL(value) } catch { return false }
  if (url.protocol !== 'https:') return false
  if (url.hostname === 'forms.gle') return url.pathname.length > 1
  return url.hostname === 'docs.google.com' && url.pathname.startsWith('/forms/')
}
