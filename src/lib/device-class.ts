// What kind of device and browser a visitor uses, coarse and non-personal (Anorak, 29 Nov, after the first real room
// left us blind: "device class and browser family worked out from the user agent, the string itself not kept").
// Only these words leave the page; the user-agent string never does.

export type DeviceClass = 'phone' | 'tablet' | 'desktop'
export type BrowserFamily = 'safari' | 'chrome' | 'firefox' | 'samsung' | 'edge' | 'opera' | 'other'
export type InAppBrowser = 'instagram' | 'facebook' | 'whatsapp' | 'telegram' | 'line' | 'linkedin' | 'twitter' | 'snapchat' | 'tiktok' | 'other-webview' | null

export function deviceClass(ua: string, maxTouchPoints = 0): DeviceClass {
  const u = ua.toLowerCase()
  if (u.includes('ipad') || (u.includes('macintosh') && maxTouchPoints > 1) || (u.includes('android') && !u.includes('mobile')) || u.includes('tablet')) return 'tablet'
  if (u.includes('iphone') || u.includes('ipod') || (u.includes('android') && u.includes('mobile')) || u.includes('mobile')) return 'phone'
  return 'desktop'
}

export function browserFamily(ua: string): BrowserFamily {
  const u = ua.toLowerCase()
  if (u.includes('samsungbrowser')) return 'samsung'
  if (u.includes('edg/') || u.includes('edga/') || u.includes('edgios/')) return 'edge'
  if (u.includes('opr/') || u.includes('opera')) return 'opera'
  if (u.includes('firefox/') || u.includes('fxios/')) return 'firefox'
  if (u.includes('crios/') || u.includes('chrome/') || u.includes('chromium/')) return 'chrome'
  if (u.includes('safari/') || u.includes('applewebkit')) return 'safari'
  return 'other'
}

/** Whether the page was opened inside another app's built-in browser (a QR scanner, a chat app), and which. */
export function inAppBrowser(ua: string): InAppBrowser {
  const u = ua.toLowerCase()
  if (u.includes('instagram')) return 'instagram'
  if (u.includes('fban') || u.includes('fbav') || u.includes('fb_iab')) return 'facebook'
  if (u.includes('whatsapp')) return 'whatsapp'
  if (u.includes('telegram')) return 'telegram'
  if (u.includes(' line/')) return 'line'
  if (u.includes('linkedinapp')) return 'linkedin'
  if (u.includes('twitter')) return 'twitter'
  if (u.includes('snapchat')) return 'snapchat'
  if (u.includes('musical_ly') || u.includes('bytedancewebview') || u.includes('tiktok')) return 'tiktok'
  if (u.includes('; wv)') || (u.includes('iphone') && !u.includes('safari/'))) return 'other-webview'
  return null
}
