// The browser refused the 3D world its graphics context: three.js throws this while <Canvas> mounts (no WebGL at all,
// or none with the attributes the Scene asks for). Told by three's own error, so it never disagrees with the renderer.
export function isWebglRefused(error: unknown): boolean {
  return error instanceof Error && /error creating webgl context/i.test(error.message)
}
