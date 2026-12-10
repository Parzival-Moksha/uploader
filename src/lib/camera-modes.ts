// ░▒▓ THE CAMERA MODES — the owner, 3 Dec 2026 (card docs/questions/2026-12-03_default-camera.md): a fourth mode,
// "third person, free mouse" (World of Warcraft style: the mouse always free, the right button held turns the camera),
// the default once Anorak has seen it. C no longer cycles the views ("not something you accidentally hit and you're in
// noclip"): Shift+C cycles the walking views, noclip keeps a key of its own (Ctrl+Shift+C), orbit stays selectable.
// The free-mouse mode is the third-person input state with the pointer rule of lib/free-mouse-turn.ts on top, so
// every check of the third-person state keeps working. Pure; website/docs/developer/free-mouse-camera.md has the
// state-by-state table. ▓▒░

export type ControlMode = 'orbit' | 'noclip' | 'third-person' | 'third-person-free'
export type BaseCamera = 'orbit' | 'noclip' | 'third-person'

export const DEFAULT_CONTROL_MODE = 'third-person-free' satisfies ControlMode

export const CONTROL_MODES: readonly ControlMode[] = ['third-person-free', 'third-person', 'orbit', 'noclip']

/** The input state a mode runs in (the free-mouse mode is the third-person state with the free-mouse rule). */
export function baseCameraOf(mode: ControlMode | string | null | undefined): BaseCamera {
  if (mode === 'orbit' || mode === 'noclip') return mode
  return 'third-person'
}

export function isFreeMouseMode(mode: unknown): boolean {
  return mode === 'third-person-free'
}

/** Walking behind the avatar (with mouse-look or a free mouse). */
export function isThirdPersonMode(mode: unknown): boolean {
  return mode === 'third-person' || mode === 'third-person-free'
}

/** Shift+C goes through these. The owner, 3 Dec 16:38 (via Anorak), his newer word: "Shift+C should rotate across
 *  noclip, third person mouse look and third person free mouse, with free mouse being the default". Orbit left the
 *  cycle (still selectable in Settings > Graphics); Ctrl+Shift+C stays a second way into noclip and back. */
export const WALKING_VIEWS: readonly ControlMode[] = ['third-person-free', 'third-person', 'noclip']

/** The next view of the cycle; from a view outside it (orbit, picked in Settings) the cycle starts at its beginning.
 *  (`painting`: kept for callers; nothing is skipped any more: the paint wand works in every view of the cycle.) */
export function nextWalkingView(current: ControlMode | string, _painting = false): ControlMode {
  const i = WALKING_VIEWS.indexOf(current as ControlMode)
  return i === -1 ? WALKING_VIEWS[0] : WALKING_VIEWS[(i + 1) % WALKING_VIEWS.length]
}

export type CameraKey = 'cycle' | 'noclip' | null

/** What a press of the camera key means: Shift alone cycles the walking views, Ctrl+Shift toggles noclip, alone nothing. */
export function cameraKeyAction(k: { cameraKey: boolean; shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }): CameraKey {
  if (!k.cameraKey || k.alt || k.meta || !k.shift) return null
  return k.ctrl ? 'noclip' : 'cycle'
}

/** Ctrl+Shift+C: into noclip (remembering the view it left), or back to that view. */
export function noclipToggle(current: ControlMode | string, before: ControlMode | null, fallback: ControlMode = DEFAULT_CONTROL_MODE): { next: ControlMode; before: ControlMode | null } {
  if (current !== 'noclip') return { next: 'noclip', before: (CONTROL_MODES as readonly string[]).includes(current) ? current as ControlMode : fallback }
  return { next: before && before !== 'noclip' ? before : fallback, before: null }
}

// ── The first-person end of the zoom (third person, free mouse only) ──
// The owner, 3 Dec: the wheel zooms "all the way into first person": the camera in front of the eyes, never inside the
// body. The third-person zoom runs 0 (closest, 1.2 m) to 1 (100 m); in the free-mouse mode it goes on below 0, one
// wheel notch (0.12) more, into the eyes, and the body is hidden from halfway in. Phones keep the third-person range.

/** How far below the closest third-person zoom the first-person end lies (one wheel notch). */
export const FIRST_PERSON_ZOOM_SPAN = 0.12
/** In front of the eyes, along the look (metres at the reference height): never inside the head. */
export const FIRST_PERSON_EYE_FORWARD = 0.14
/** The eyes below the top of the head (metres). */
export const FIRST_PERSON_EYE_BELOW_TOP = 0.11

/** The lowest zoom the wheel may reach: the first-person end with a free mouse, else the closest third person. */
export function zoomFloor(freeMouse: boolean, phone: boolean): number {
  return freeMouse && !phone ? -FIRST_PERSON_ZOOM_SPAN : 0
}

/** 0 in third person, 1 at the eyes, eased between. */
export function firstPersonBlend(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom >= 0) return 0
  const t = Math.min(1, -zoom / FIRST_PERSON_ZOOM_SPAN)
  return t * t * (3 - 2 * t)
}

/** The body is hidden once the camera is past halfway to the eyes (it would pass through the head after that). */
export function firstPersonBodyHidden(blend: number): boolean {
  return blend >= 0.5
}

/** The first-person camera: at the eyes and a little in front of them (horizontally, along the look), looking along
 *  the third-person view direction (azimuth and elevation as PlayerAvatar keeps them: the third-person camera sits at
 *  (sin az cos el, sin el, cos az cos el) from the head and looks back at it). */
export function firstPersonCamera(feet: { x: number; y: number; z: number }, avatarHeight: number, azimuth: number, elevation: number, scale = 1): {
  position: { x: number; y: number; z: number }
  look: { x: number; y: number; z: number }
} {
  const fx = -Math.sin(azimuth)
  const fz = -Math.cos(azimuth)
  const eyeY = feet.y + Math.max(0.3, avatarHeight - FIRST_PERSON_EYE_BELOW_TOP * scale)
  const ahead = FIRST_PERSON_EYE_FORWARD * scale
  const ce = Math.cos(elevation)
  return {
    position: { x: feet.x + fx * ahead, y: eyeY, z: feet.z + fz * ahead },
    look: { x: fx * ce, y: -Math.sin(elevation), z: fz * ce },
  }
}

// ── The free mouse as everyone's default (Anorak 3 Dec 10:35, (b): a one-time switch, Shift+C is the way back) ──
/** Set in the browser once the switch has been made there: after it, whatever he picks stays picked. */
export const FREE_MOUSE_ADOPTED_KEY = 'oasis-free-mouse-default-v1'

/** The one-time switch: a saved plain third person (mouse-look, the old default) or no saved mode becomes the free
 *  mouse, once per browser; orbit, noclip or the free mouse itself stay as chosen. After it (adopted), nothing changes:
 *  Shift+C back to mouse-look sticks. */
export function adoptFreeMouseDefault(saved: unknown, adopted: boolean): { mode: ControlMode | null; adopt: boolean } {
  if (adopted) return { mode: null, adopt: false }
  if (saved === undefined || saved === null || saved === 'third-person') return { mode: DEFAULT_CONTROL_MODE, adopt: true }
  return { mode: null, adopt: true }
}
