// A tab remembers where its wall was. No credentials, audience responses or quiz key.
// The room still requires the original HttpOnly owner cookie on every /seat request.
export type Deck = { world: string, boards: string[] }

function key(world?: string) {
  return 'oasis.poll.' + process.env.NEXT_PUBLIC_POLL_PORT + (world === undefined ? '.wall' : '.deck.' + world)
}

export function savedWall(world?: string): { code: string, boards?: string[] } | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(key(world)) || 'null')
    if (typeof data?.code !== 'string' || !/^\d{6}$/.test(data.code)) return
    if (world !== undefined && (!Array.isArray(data.boards) || !data.boards.length || data.boards.length > 500 ||
      data.boards.some((id: unknown) => typeof id !== 'string'))) return
    return data
  } catch { return }
}

export function rememberWall(code: string, deck?: Deck) {
  try {
    sessionStorage.setItem(key(deck?.world), JSON.stringify({ code, boards: deck?.boards }))
  } catch { /* Storage is optional for a live show. */ }
}

export function forgetWall(code: string, world?: string) {
  if (savedWall(world)?.code !== code) return
  try { sessionStorage.removeItem(key(world)) } catch { /* storage disabled */ }
}
