// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// OASIS - Next.js Configuration
// The 3D engine where words become matter
// ─═̷─═̷─🔥─═̷─═̷─ Standalone mode — no longer nested in Parzival monorepo ─═̷─═̷─🔥─═̷─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const requireHere = createRequire(import.meta.url)
// Resolve the exact troika-three-text package directory used by @react-three/drei so our central
// configureTextBuilder() call shares the single ESM CONFIG instance under pnpm strict node_modules.
const troikaThreeTextDir = path.dirname(
  createRequire(requireHere.resolve('@react-three/drei/package.json')).resolve('troika-three-text/package.json'),
)

const villageWebpackCache = process.env.OASIS_VILLAGE_WEBPACK_CACHE
const disableHmr = process.env.DISABLE_HMR === '1'
const checkVillageTypesAfterCompile = villageWebpackCache && process.env.OASIS_VILLAGE_CHECK_TYPES_AFTER_COMPILE === '1'
const publicBuildInputs = Object.entries(process.env)
  .filter(([key]) => key.startsWith('NEXT_PUBLIC_') || key === 'OASIS_MODE')
  .sort()
// The room server's sources import each other as './x.js' (its own build is Node16 ESM); the page imports a few of them
// (collab-jpeg, collab-glb, collab-sanitize), so webpack maps '.js' to '.ts' there, and only there.
const roomServerSrc = fileURLToPath(new URL('./packages/oasis-room-server/src/', import.meta.url))
const publicBuildVersion = createHash('sha256').update(JSON.stringify(publicBuildInputs)).digest('hex')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Blue-green builds: NEXT_DIST_DIR=.next-staging for dev:agent mode
  ...(process.env.NEXT_DIST_DIR && { distDir: process.env.NEXT_DIST_DIR }),
  // The pinned village builder checks the generated types before it can move this slot into place.
  ...(checkVillageTypesAfterCompile && { typescript: { ignoreBuildErrors: true } }),

  // No file tracing: it only serves `output: 'standalone'`, which the Oasis never builds. With the Oasis on another
  // drive than the Windows home folder (D: and C:), the tracer takes the home folder for a part of the app, scans
  // all of it and crashes the build on a protected link there (EPERM, 9 Dec 2026, the third laptop).
  outputFileTracing: false,

  experimental: {
    // A quiet build of his copy (scripts/oasis-village-build.mjs --quiet): 4 build workers on its 4 cores.
    ...(Number(process.env.OASIS_NEXT_CPUS) > 0 ? { cpus: Number(process.env.OASIS_NEXT_CPUS) } : {}),
  },

  // Allow loading models from external sources if needed
  images: {
    unoptimized: true,
  },

  // Expose empty basePath to client code — root-served, no /oasis prefix
  env: {
    NEXT_PUBLIC_BASE_PATH: '',
    // The mode at build time, for the few defaults the browser needs before /api/session/init answers
    // (a hosted visitor's first body: src/lib/profile-defaults.ts). Empty for the local Oasis.
    NEXT_PUBLIC_OASIS_MODE: process.env.OASIS_MODE || '',
  },

  webpack: (config, { dev }) => {
    config.resolve = config.resolve || {}
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      'troika-three-text': troikaThreeTextDir,
    }
    config.module.rules.push({ test: /\.ts$/, include: roomServerSrc, resolve: { extensionAlias: { '.js': ['.ts', '.js'] } } })
    if (dev && disableHmr) {
      config.watchOptions = { ignored: /.*/ }
    }
    // Pinned village builds can keep their webpack cache outside the slot they replace.
    if (!dev && villageWebpackCache && config.cache?.type === 'filesystem') {
      config.cache.cacheDirectory = villageWebpackCache
      config.cache.version += `|village:${process.env.OASIS_VILLAGE_WEBPACK_CACHE_VERSION || ''}:${publicBuildVersion}`
      // Expire old pinned-commit entries on subsequent stores in this shared directory.
      config.cache.maxAge = 24 * 60 * 60 * 1000
    }
    return config
  },

  // Serve /presentation as static HTML (reveal.js slides)
  async rewrites() {
    return {
      afterFiles: [
        {
          source: '/presentation',
          destination: '/presentation/index.html',
        },
      ],
      // A built copy (next start) serves only the public/ files that were there when it started: a picture, video,
      // song, voice, model or screenshot made while he plays answered 404 (27 Nov 19:23, the first evening on the
      // built copy). When no page and no startup file matches a path that ends in a file extension, read it from
      // disk on this request (src/app/api/public-file/[...path]/route.ts: the same files, content type, ranges).
      fallback: [
        {
          source: '/:path((?!api/|_next/).*\\.[A-Za-z0-9]{1,8})',
          destination: '/api/public-file/:path',
        },
      ],
    }
  },

  // ─═̷─═̷─🔒─═̷─═̷─ Security headers ─═̷─═̷─🔒─═̷─═̷─
  async headers() {
    const securityHeaders = [
      // SAMEORIGIN, not DENY: the in-world browser frames the Oasis's own pages (builder, artifacts).
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // Allow first-party mic/camera features on Oasis itself while keeping geolocation off.
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
      // The deployed Oasis only (Hacker, 24 Dec): no plugin content, no page that turns our addresses round, no frame elsewhere.
      ...(process.env.OASIS_MODE === 'hosted' ? [{ key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" }] : []),
    ]
    const immutableAssetHeaders = [
      { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
      ...securityHeaders,
    ]
    return [
      { source: '/models/:path*', headers: immutableAssetHeaders },
      { source: '/avatars/:path*', headers: immutableAssetHeaders },
      { source: '/ground/:path*', headers: immutableAssetHeaders },
      { source: '/hdri/:path*', headers: immutableAssetHeaders },
      { source: '/textures/:path*', headers: immutableAssetHeaders },
      { source: '/thumbs/:path*', headers: immutableAssetHeaders },
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      // The Academy's door (public/academy-door.html): a page a visitor pasted runs inside it. The first header closes the
      // network to it where a browser knows it (Chrome; WebRTC and link rel=prerender too), others ignore it. The policy
      // takes the place of the one above, whose base-uri would refuse the base that hides our address (Hacker, 27 Dec).
      {
        source: '/academy-door.html',
        headers: [
          { key: 'Connection-Allowlist', value: '()' },
          { key: 'Content-Security-Policy', value: "object-src 'none'; frame-ancestors 'self'" },
        ],
      },
    ]
  },
}

export default nextConfig
