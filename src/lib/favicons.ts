import type { Metadata, MetadataRoute } from 'next'

// ░▒▓ 04515 CYBER CREST FAVICONS — Host-aware multi-size PNG/ICO/PWA icons ▓▒░
// Master artwork: forged-gold "04 / 515" numerals & metallic bronze bevel kept identical
// across every Oasis host; only the inner portal energy glow tints per subdomain so tabs,
// installed local windows, iOS home screens, and Meta Quest PWAs are unmistakable at a glance.

export type FaviconVariantId =
  | 'local'
  | 'main'
  | 'demo'
  | 'forms'
  | 'powerpoint'
  | 'collab'
  | '3d'

export interface FaviconVariantSpec {
  id: FaviconVariantId
  label: string
  shortName: string
  appName: string
  description: string
  themeColor: string
  icon16: string
  icon32: string
  icon48: string
  apple180: string
  icon192: string
  icon512: string
  ico: string
  maskable512: string
}

function crestPaths(id: FaviconVariantId) {
  const base = `/icons/crest/crest-${id}`
  return {
    icon16: `${base}-16.png`,
    icon32: `${base}-32.png`,
    icon48: `${base}-48.png`,
    apple180: `${base}-180.png`,
    icon192: `${base}-192.png`,
    icon512: `${base}-512.png`,
    ico: `${base}.ico`,
    maskable512: id === 'local' ? '/icons/oasis-local-maskable-512.png' : `${base}-maskable-512.png`,
  }
}

export const FAVICON_VARIANTS: Record<FaviconVariantId, FaviconVariantSpec> = {
  local: {
    id: 'local',
    label: 'Local Oasis',
    shortName: 'Oasis',
    appName: 'Oasis',
    description: 'Your Oasis: the village of your agents, on this computer.',
    themeColor: '#0b1a24',
    ...crestPaths('local'),
    maskable512: '/icons/oasis-local-maskable-512.png',
  },
  main: {
    id: 'main',
    label: 'Main Site',
    shortName: 'Oasis',
    appName: 'Oasis',
    description: 'Text-to-3D world builder',
    themeColor: '#0a1530',
    ...crestPaths('main'),
  },
  demo: {
    id: 'demo',
    label: 'Demo',
    shortName: 'Oasis Demo',
    appName: 'Oasis Demo',
    description: 'Walk, build and cast spells in the Oasis demo.',
    themeColor: '#082016',
    ...crestPaths('demo'),
  },
  forms: {
    id: 'forms',
    label: 'Forms',
    shortName: 'Oasis Forms',
    appName: 'Oasis Forms',
    description: 'Turn a Google Form into a lit 3D hall.',
    themeColor: '#240a10',
    ...crestPaths('forms'),
  },
  powerpoint: {
    id: 'powerpoint',
    label: 'PowerPoint / Slides',
    shortName: 'Oasis Slides',
    appName: 'Oasis Slides',
    description: 'Walk through your presentation as a 3D gallery.',
    themeColor: '#190c2b',
    ...crestPaths('powerpoint'),
  },
  collab: {
    id: 'collab',
    label: 'Collab',
    shortName: 'Oasis Collab',
    appName: 'Oasis Collab',
    description: 'Shared 3D rooms you walk into together.',
    themeColor: '#240a1e',
    ...crestPaths('collab'),
  },
  '3d': {
    id: '3d',
    label: '3D / VR',
    shortName: 'Oasis 3D',
    appName: 'Oasis 3D',
    description: 'Immersive 3D & VR worlds on 04515.',
    themeColor: '#072022',
    ...crestPaths('3d'),
  },
}

export const FAVICON_VARIANT_IDS = Object.keys(FAVICON_VARIANTS) as FaviconVariantId[]

/** Extract a clean lowercase hostname without port, brackets, trailing dot, or proxy hops. */
export function normalizeHost(rawHost: string | null | undefined): string {
  if (!rawHost) return ''
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? ''
  if (!first) return ''
  let host = first
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    host = end > 0 ? host.slice(1, end) : host.slice(1)
  } else {
    const colon = host.indexOf(':')
    if (colon >= 0) host = host.slice(0, colon)
  }
  return host.replace(/\.+$/, '')
}

const SUBDOMAIN_TO_VARIANT: Record<string, FaviconVariantId> = {
  www: 'main',
  demo: 'demo',
  forms: 'forms',
  powerpoint: 'powerpoint',
  slides: 'powerpoint',
  collab: 'collab',
  '3d': '3d',
}

/** Map a request Host / X-Forwarded-Host header to its 04515 Cyber Crest variant. */
export function resolveFaviconVariant(
  rawHost: string | null | undefined,
  options?: { hostedDefault?: boolean },
): FaviconVariantId {
  const host = normalizeHost(rawHost)
  if (!host) return options?.hostedDefault ? 'main' : 'local'

  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') {
    return 'local'
  }
  if (host === '04515.xyz') return 'main'

  if (host.endsWith('.04515.xyz')) {
    const sub = host.slice(0, -'.04515.xyz'.length)
    const leaf = sub.split('.')[0] ?? ''
    return SUBDOMAIN_TO_VARIANT[leaf] ?? 'main'
  }

  // Local dev / test previews such as collab.localhost or demo.localhost.
  if (host.endsWith('.localhost')) {
    const sub = host.slice(0, -'.localhost'.length)
    const leaf = sub.split('.')[0] ?? ''
    return SUBDOMAIN_TO_VARIANT[leaf] ?? 'local'
  }

  return options?.hostedDefault ? 'main' : 'local'
}

/** Build Next.js Metadata.icons entries pointing at static file paths for a specific variant. */
export function buildMetadataIcons(variant: FaviconVariantId): NonNullable<Metadata['icons']> {
  const spec = FAVICON_VARIANTS[variant]
  return {
    icon: [
      { url: spec.icon32, sizes: '32x32', type: 'image/png' },
      { url: spec.icon16, sizes: '16x16', type: 'image/png' },
      { url: spec.icon48, sizes: '48x48', type: 'image/png' },
      { url: spec.icon192, sizes: '192x192', type: 'image/png' },
      { url: spec.ico, type: 'image/x-icon' },
    ],
    shortcut: [{ url: spec.ico, type: 'image/x-icon' }],
    apple: [{ url: spec.apple180, sizes: '180x180', type: 'image/png' }],
  }
}

/**
 * Static root-layout Metadata.icons entries pointing to host-resolved icon route URLs
 * (/crest-icon/*) so root layout stays 100% static/cacheable (no headers() / generateMetadata())
 * while every subdomain still serves its own color-tinted 04515 Cyber Crest.
 */
export function buildStaticRouteMetadataIcons(): NonNullable<Metadata['icons']> {
  return {
    icon: [
      { url: '/crest-icon/32.png', sizes: '32x32', type: 'image/png' },
      { url: '/crest-icon/16.png', sizes: '16x16', type: 'image/png' },
      { url: '/crest-icon/48.png', sizes: '48x48', type: 'image/png' },
      { url: '/crest-icon/192.png', sizes: '192x192', type: 'image/png' },
      { url: '/crest-icon/favicon.ico', type: 'image/x-icon' },
    ],
    shortcut: [{ url: '/crest-icon/favicon.ico', type: 'image/x-icon' }],
    apple: [{ url: '/crest-icon/180.png', sizes: '180x180', type: 'image/png' }],
  }
}

export const CREST_ICON_FILES = ['16.png', '32.png', '48.png', '180.png', '192.png', '512.png', 'maskable-512.png', 'favicon.ico'] as const
export type CrestIconFile = (typeof CREST_ICON_FILES)[number]

/** Map an allowlisted /crest-icon/[file] param + resolved host variant to its public relative path & MIME type. */
export function resolveCrestIconFile(
  variant: FaviconVariantId,
  file: string,
): { publicPath: string; contentType: string } | null {
  const spec = FAVICON_VARIANTS[variant]
  switch (file) {
    case '16.png': return { publicPath: spec.icon16, contentType: 'image/png' }
    case '32.png': return { publicPath: spec.icon32, contentType: 'image/png' }
    case '48.png': return { publicPath: spec.icon48, contentType: 'image/png' }
    case '180.png': return { publicPath: spec.apple180, contentType: 'image/png' }
    case '192.png': return { publicPath: spec.icon192, contentType: 'image/png' }
    case '512.png': return { publicPath: spec.icon512, contentType: 'image/png' }
    case 'maskable-512.png': return { publicPath: spec.maskable512, contentType: 'image/png' }
    case 'favicon.ico': return { publicPath: spec.ico, contentType: 'image/x-icon' }
    default: return null
  }
}

/** Build a host-aware Web App Manifest (used by /manifest.webmanifest and Meta Quest / desktop PWAs). */
export function buildManifestForVariant(variant: FaviconVariantId): MetadataRoute.Manifest {
  const spec = FAVICON_VARIANTS[variant]
  const icons: MetadataRoute.Manifest['icons'] = [
    { src: spec.icon48, sizes: '48x48', type: 'image/png', purpose: 'any' },
    { src: spec.icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: spec.icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: spec.maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ]

  if (variant === 'local') {
    return {
      id: '/?app=oasis-local',
      name: spec.appName,
      short_name: spec.shortName,
      description: spec.description,
      start_url: '/?profile=village',
      scope: '/',
      display: 'standalone',
      background_color: '#000000',
      theme_color: spec.themeColor,
      orientation: 'any',
      icons,
    }
  }

  return {
    id: '/',
    name: spec.appName,
    short_name: spec.shortName,
    description: spec.description,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: spec.themeColor,
    orientation: 'any',
    icons,
  }
}
