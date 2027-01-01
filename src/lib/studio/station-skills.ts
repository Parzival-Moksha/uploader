// ░▒▓ STUDIO — a station whose skill this machine doesn't have yet stands semi-transparent ▓▒░
// The owner, 1 Dec: "grayed out or semi-transparent, to show you don't have the skill yet". v2: eleven stations, the
// listening pair and the crowning skill, each mapped by its crafted scene's name to the Academy skill id (the Academy
// villager's table, ee9f0816). Whether the machine has a skill: hasAcademySkill (any of its agents has it verified).
// While the Academy is not loaded nothing greys (never on a guess). Pure: the caller passes `has`.

export const STATION_FADED_OPACITY = 0.4

/** Crafted scene name -> the Academy skill that makes the station solid. */
export const STATION_SKILLS: Readonly<Record<string, string>> = {
  'Studio · Captions': 'captions',
  'Studio · Style': 'cleancut',
  'Studio · Hook': 'hook',
  'Studio · Sound fx': 'soundfx',
  'Studio · Video fx': 'vfx',
  'Studio · Music': 'musicbed',
  'Studio · Thumbnail': 'thumbnails',
  'Studio · Illustration': 'imagegen',
  'Studio · Ai voice': 'aivoice',
  'Studio · Upload text': 'uploadtext',
  'Studio · Upload': 'youtube',
  'Studio · Shorts': 'shorts',
  'Studio · Transcription': 'transcription',
  'Studio · Diarization': 'diarization',
  'Studio · prompt inside the video': 'prompt',
}

/** Crafted scene name -> the station's control (Debugger's select): pressing it pulses the building (the owner, 11:57). */
export const STATION_CONTROLS: Readonly<Record<string, string>> = {
  'Studio · Captions': 'studio-captions',
  'Studio · Style': 'studio-style',
  'Studio · Hook': 'studio-hook',
  'Studio · Sound fx': 'studio-sfx',
  'Studio · Video fx': 'studio-vfx',
  'Studio · Music': 'studio-music',
  'Studio · Music (showcase)': 'studio-music',
  'Studio · Thumbnail': 'studio-thumbnail',
  'Studio · Illustration': 'studio-illustration',
  'Studio · Ai voice': 'studio-voice',
  'Studio · Upload text': 'studio-uploadtext',
  'Studio · Shorts': 'studio-shorts',
  'Studio · Transcription': 'studio-transcription',
  'Studio · Diarization': 'studio-diarization',
  'Studio · prompt inside the video': 'studio-prompt',
  'Studio · Effect labels': 'studio-fxcorner',
  'Studio · Upload': 'studio-upload',
  'Studio · Filler words': 'studio-fillers',
  'Studio · Pacing': 'studio-pacing',
  'Studio · Cutting Pauses': 'studio-pacing',
}

export const PULSE_S = 0.42

/** The building's swell after a press, t seconds after it: up fast, settling back (1 before and after). */
export function pressPulseScale(t: number): number {
  if (!(t >= 0) || t >= PULSE_S) return 1
  const u = t / PULSE_S
  return 1 + 0.09 * Math.sin(u * Math.PI) * (1 - 0.4 * u)
}

export function stationOpacity(sceneName: string, known: boolean, has: (skillId: string) => boolean): number {
  const skill = STATION_SKILLS[sceneName]
  if (!skill || !known) return 1
  return has(skill) ? 1 : STATION_FADED_OPACITY
}

/** The scene drawn at that opacity: every primitive's own opacity scaled (1 leaves the scene as it is). */
export function fadeSceneObjects<T extends { opacity?: number }>(objects: readonly T[], opacity: number): T[] {
  if (opacity >= 1) return objects as T[]
  return objects.map(object => ({ ...object, opacity: (object.opacity ?? 1) * opacity }))
}
