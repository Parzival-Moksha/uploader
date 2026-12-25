// Is this page or server a hosted build (04515)? Next writes the value in at build time.
// The one place that reads it; a page hook that also honours the server's runtime mode is
// useIsHostedOasis (oasis-mode-client.tsx).
export function isHostedBuild(): boolean {
  return process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'
}
