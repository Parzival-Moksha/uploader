/** Starting a check never marks a skill. A refused or unanswered request remains an error to show and retry. */
export async function requestProfCheck(input: { trainee: string; skill: string; name: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch('/api/academy/prof', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })
    const data = await response.json().catch(() => null) as { job?: { state?: unknown }; error?: unknown } | null
    if (response.ok && ['checking', 'passed', 'not-yet', 'error'].includes(String(data?.job?.state))) return { ok: true }
    return { ok: false, error: typeof data?.error === 'string' ? data.error : 'Prof could not start a check. Try again.' }
  } catch {
    return { ok: false, error: 'The Oasis is not answering. Nothing was marked: try again.' }
  }
}
