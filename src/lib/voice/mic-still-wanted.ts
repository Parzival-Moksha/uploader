// A microphone asked for, and the person gone before the browser's question was answered.
//
// The permission question stays up after its panel closes. Answered with Allow, the microphone comes on for a page that
// has nothing to hear it with and no button to turn it off. So whoever asks looks, as the stream arrives, whether it is
// still wanted, and either keeps it where its own stop finds it or switches it off here (Academy's C019, 1 Jan 2027).
// The look and the keeping stand in one piece, with no await between them: a Cancel in between would find nothing to
// stop (Sol Reviewer).

export function stopMic(stream: MediaStream | null | undefined): void {
  for (const track of stream?.getTracks() ?? []) {
    try { track.stop() } catch { /* already gone */ }
  }
}

/** True: still wanted, and `keep` has it. False: nobody waits for it any more, and it is off. */
export function keepMicIfWanted(stream: MediaStream, wanted: () => boolean, keep: (stream: MediaStream) => void): boolean {
  if (!wanted()) { stopMic(stream); return false }
  keep(stream)
  return true
}
