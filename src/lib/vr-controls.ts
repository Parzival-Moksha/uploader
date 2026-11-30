/** WebXR standard gamepad layout: trigger, squeeze, touchpad, stick, A/X, B/Y. */
export function vrStick(axes: readonly number[]): [number, number] {
  const x = axes.length >= 4 ? axes[2] : axes[0] ?? 0
  const y = axes.length >= 4 ? axes[3] : axes[1] ?? 0
  const length = Math.hypot(x, y)
  if (!Number.isFinite(length) || length < 0.18) return [0, 0]
  const strength = Math.min(1, (length - 0.18) / 0.82)
  return [x / length * strength, y / length * strength]
}

/** A turn requires the stick to return to centre before another turn. */
export function vrSnapTurn(x: number, latched: boolean): { radians: number; latched: boolean } {
  if (Math.abs(x) < 0.3) return { radians: 0, latched: false }
  if (latched || Math.abs(x) < 0.65) return { radians: 0, latched }
  return { radians: -Math.sign(x) * Math.PI / 6, latched: true }
}

export function vrWalkStep(x: number, y: number, yaw: number, delta: number): [number, number] {
  const dt = Number.isFinite(delta) ? Math.max(0, Math.min(delta, 0.05)) : 0
  const speed = 1.4 * dt
  return [(x * Math.cos(yaw) + y * Math.sin(yaw)) * speed,
    (-x * Math.sin(yaw) + y * Math.cos(yaw)) * speed]
}

/** Teleports stay near the player and on upward-facing ground, never roofs or walls. */
export function vrTeleportAllowed(distance: number, normalY: number, hitY: number, terrainY: number): boolean {
  return [distance, normalY, hitY, terrainY].every(Number.isFinite)
    && distance >= 0.25 && distance <= 12 && normalY >= 0.8 && Math.abs(hitY - terrainY) < 0.25
}

/** Word wrapping for a real WebGL panel (DOM/Html overlays do not appear in immersive VR). */
export function vrTextLines(text: string, columns = 72): string[] {
  const result: string[] = []
  for (const paragraph of text.replace(/<spoken>[\s\S]*?<\/spoken>/g, '').split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > columns) { result.push(line); line = '' }
      // Long URLs and unbroken output must not run off the panel.
      let remaining = word
      while (remaining.length > columns) {
        if (line) { result.push(line); line = '' }
        result.push(remaining.slice(0, columns)); remaining = remaining.slice(columns)
      }
      if (remaining) line += (line ? ' ' : '') + remaining
    }
    result.push(line)
  }
  return result
}
