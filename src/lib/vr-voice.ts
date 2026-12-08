type VoiceRow = { agentId: string; phase: string; startedAt: number }

/** Until voice takes have owners, never adopt or stop an existing desktop clip as the grip's recording. */
export function vrVoiceBlockMessage(rows: readonly VoiceRow[], agentId: string | null,
  ours?: { agentId: string; startedAt: number }): string {
  const other = rows.filter(row => !(ours && row.agentId === ours.agentId && row.startedAt === ours.startedAt))
  if (other.some(row => row.phase === 'recording')) {
    return 'A voice message is still recording on the desktop: send or stop it there, then the left grip records here.'
  }
  const target = other.find(row => row.agentId === agentId && row.phase !== 'idle')
  if (target?.phase === 'unsent') return 'An unsent voice message waits on the desktop: send or discard it there, then record here.'
  if (target?.phase === 'sending') return 'A voice message is sending on the desktop. Wait for it to finish, then record here.'
  return ''
}
