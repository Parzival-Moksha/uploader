import { getAudioListener } from '@/components/CameraController'
import { useAudioManager } from '@/lib/audio-manager'

// One continuous arc, even with multiple casters. Narrow buzz underneath
// irregular, very short discharges. Always use the camera's existing bus.
export function arcSound() {
  let voice: { gain: GainNode; source: AudioBufferSourceNode } | undefined
  return (level: number) => {
    const audio = useAudioManager.getState()
    const listener = level && !audio.muted && audio.volume > 0 ? getAudioListener() : null
    if (!listener || listener.context.state === 'closed') {
      if (voice) {
        const { gain, source } = voice
        const now = gain.context.currentTime
        gain.gain.setTargetAtTime(0, now, .012)
        source.stop(now + .065)
        voice = undefined
      }
      return
    }
    const ctx = listener.context
    if (!voice) {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      const source = ctx.createBufferSource(), gain = ctx.createGain()
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const wave = buffer.getChannelData(0)
      let pop = 0, last = 0
      for (let i = 0; i < wave.length; i++) {
        const t = i * 2 * Math.PI / wave.length
        if (Math.random() < .0012) pop = .5
        const noise = Math.random() - .5
        wave[i] = .21*Math.sin(86*t + .9*Math.sin(14*t)) + .09*Math.sin(258*t)
          + (noise - last) * (.038 + pop) + .07*noise
        last = noise
        pop *= .981
      }
      source.buffer = buffer
      source.loop = true
      gain.gain.value = 0
      source.connect(gain).connect(listener.getInput())
      source.onended = () => { source.disconnect(); gain.disconnect() }
      source.start()
      voice = { source, gain }
    }
    voice.gain.gain.setTargetAtTime(level * audio.volume * .55, ctx.currentTime, .02)
  }
}
