// ░▒▓ OBJECTS DRAWN BY CODE, NOT LOADED FROM A MODEL FILE ▓▒░
// A catalog object whose `path` is 'procedural:<name>' has no file: WorldObjects draws it with a component. Everything that
// would fetch a model for a catalog path (a preload, a thumbnail render) skips these.

export const SUMMONING_CIRCLE_PATH = 'procedural:summoning-circle'

export function isProceduralPath(path: string | null | undefined): boolean {
  return typeof path === 'string' && path.startsWith('procedural:')
}
