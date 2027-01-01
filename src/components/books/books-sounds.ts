// What the receipts sound like: a little printer, paper, a till. Made in the browser, no files (lib/game-menu/menu-sounds).
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { noise, playRecipe, tone, type Recipe } from '@/lib/game-menu/menu-sounds'

const SOUNDS = {
  /** A thermal printer, line by line. */
  print: [(c, o, t) => {
    for (let i = 0; i < 15; i++) {
      const at = i * 0.072
      noise(c, o, t + at, 0.045, 0.1, 5200)
      tone(c, o, t, { type: 'square', from: 1180 + (i % 3) * 90, length: 0.035, gain: 0.018, at })
      tone(c, o, t, { type: 'sine', from: 118, length: 0.05, gain: 0.09, at })
    }
  }, 1.2],
  tear: [(c, o, t) => { for (let i = 0; i < 7; i++) noise(c, o, t + i * 0.022, 0.05, 0.16 + i * 0.02, 3200 + i * 900) }, 0.4],
  /** The till: money came in. */
  till: [(c, o, t) => {
    noise(c, o, t, 0.05, 0.25, 2400)
    ;[1318, 1760, 2637].forEach((from, i) => tone(c, o, t, { type: 'sine', from, length: 0.5 - i * 0.08, gain: 0.13, at: 0.05 + i * 0.065 }))
  }, 0.9],
  open: [(c, o, t) => { noise(c, o, t, 0.11, 0.16, 3600); tone(c, o, t, { type: 'sine', from: 320, to: 560, length: 0.16, gain: 0.09, attack: 0.02 }) }, 0.4],
  shut: [(c, o, t) => { noise(c, o, t, 0.08, 0.12, 2200); tone(c, o, t, { type: 'sine', from: 480, to: 260, length: 0.14, gain: 0.08, attack: 0.02 }) }, 0.4],
  /** Slips sliding into their new places. */
  shuffle: [(c, o, t) => { for (let i = 0; i < 4; i++) noise(c, o, t + i * 0.035, 0.03, 0.07, 4200 - i * 500) }, 0.3],
} satisfies Record<string, [Recipe, number]>

export function bookSound(name: keyof typeof SOUNDS) {
  const [recipe, seconds] = SOUNDS[name]
  playRecipe(useGameMenu.getState().prefs.sound, recipe, seconds)
}
