// Central 3D text font configuration for troika-three-text (used by @react-three/drei <Text>).
// Imported before the first <Text> renders so Latin text (including accented & Hungarian ő ű) always
// comes from our own shipped font instead of fetching Roboto from cdn.jsdelivr.net.
// unicodeFontsURL is intentionally left unset so emoji and non-Inter scripts may still fall back outside.

import { configureTextBuilder } from 'troika-three-text'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export const DEFAULT_3D_FONT_URL = `${BASE}/fonts/inter-regular-400.woff`

let configured = false

export function configureDefault3DFont(): void {
  if (configured) return
  configured = true
  configureTextBuilder({ defaultFontURL: DEFAULT_3D_FONT_URL })
}

configureDefault3DFont()
