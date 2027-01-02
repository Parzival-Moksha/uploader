// The glass is between the WebGL canvas and the HUD. Do not copy the WebGL
// framebuffer back to the CPU, resize the drawing buffer or filter the controls.
export interface StepOptics {
  filter?: string
  transform?: string
  background?: string
  clip?: string
  opacity?: number
}

export function slideOptics(id: string, t: number, direction: 1 | -1, seconds: number): StepOptics | null {
  if (!(t > 0 && t < 1)) return null
  const p = Math.sin(Math.PI * t) ** 2
  const speed = p * Math.min(1.5, 1.4 / Math.max(0.25, seconds))
  const peak = p ** 5
  const x = direction === 1 ? t : 1 - t
  switch (id) {
    case 'turntable':
      return {
        transform: `perspective(140vmax) rotateY(${direction * (t < 0.5 ? -1 : 1) * 90 * p ** 2}deg)`,
        background: 'linear-gradient(100deg,#030710,#241d30,#050b15)', opacity: p ** 14,
      }
    case 'whip':
      return {
        filter: `blur(${Math.min(18, speed * 22) * peak}px)`,
        transform: `scale(${1 + peak * 1.3},${1 + peak * 0.15})`,
        background: 'linear-gradient(0deg,#172e4f,#dfb18a 47%,#fff5dc 49%,#76594a 52%,#20263d)', opacity: p ** 19,
      }
    case 'dive':
      return {
        filter: `blur(${p ** 2 * 15}px)`, transform: `scale(${1 + 0.36 * peak})`,
        background: 'radial-gradient(ellipse,#ffeac2,#d87942 15%,#392136 45%,#080d20 74%)', opacity: Math.min(1, p ** 6 * 1.28),
      }
    case 'rack-focus':
      return { filter: `blur(${p ** 2 * 15}px) saturate(${1 + p * 0.6})`, transform: `scale(${1 + p * 0.14})` }
    case 'speed-streak':
      return {
        filter: `blur(${speed * 4}px)`, transform: `scaleX(${1 + speed * 0.55}) scaleY(${1 + speed * 0.06})`,
        background: `radial-gradient(ellipse, transparent 26%, #14213988), repeating-conic-gradient(from ${x * 5}deg, #fcf1d955 0deg, transparent 0.22deg 3.7deg, #9dddff22 4deg, transparent 4.1deg 8.5deg)`,
        opacity: Math.min(1, speed),
      }
    case 'prism':
      return {
        filter: `saturate(${1 + p}) hue-rotate(${direction * 20 * p}deg) contrast(${1 + 0.3 * p})`,
        background: `linear-gradient(112deg,transparent 16%,#fd315399 30%,#ffc85577 34%,#44ffff99 38%,#545aff99 42%,transparent 55%) ${(1 - x) * 100}% 0 / 300% 100%`,
        opacity: p,
      }
    case 'flare':
      return {
        background: `radial-gradient(ellipse 75% 4% at ${x * 100}% 42%,#fff8df,#ffb95177 30%,transparent 92%),radial-gradient(ellipse at ${x * 100}% 42%,#fff1c8 2%,#ffc76eaa 26%,#fb521b77 47%,transparent 72%)`,
        opacity: p,
      }
    case 'shutter': {
      const blade = Math.min(1, p * 1.055) * 64
      return {
        background: 'linear-gradient(168deg,#090e17 20%,#2c4050 49.6%,#dbb477 49.9%,#050810 50%,#182433)',
        clip: blade >= 61.5 ? undefined : `polygon(0 0,100% 0,100% ${blade - 23}%,0 ${blade}%,0 ${123 - blade}%,100% ${100 - blade}%,100% 100%,0 100%)`,
      }
    }
    case 'cyanotype':
      return {
        filter: `grayscale(${p}) invert(${p}) sepia(${p}) hue-rotate(${158 * p}deg) saturate(${1 + 2.8 * p}) contrast(${1 + p * 0.32})`,
        background: 'linear-gradient(150deg,#246792,#060c26)', opacity: p * 0.32,
      }
    case 'iris': {
      const radius = 76 - 80 * p
      return { background: `radial-gradient(circle,transparent ${radius}vmax,#c99a61 ${radius + 0.15}vmax,#080909 ${radius + 0.3}vmax)` }
    }
    default: return null
  }
}
