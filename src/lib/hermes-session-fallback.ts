// A Hermes chat whose only copy is in the saved session cache (the native session store answers 500 or "not
// available" for it) still opens: the saved copy is read when the native detail fails (Merge Kid's page hold 4222).
export async function hermesMessagesWhenNativeFails<T>(
  sessionId: string,
  mergeMessages: T[] | undefined,
  readSavedCopy: (sessionId: string) => Promise<T[]>,
): Promise<T[]> {
  if (mergeMessages && mergeMessages.length > 0) return mergeMessages
  if (!sessionId) return []
  try {
    const saved = await readSavedCopy(sessionId)
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}
