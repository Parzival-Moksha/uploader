// ░▒▓ WHEN THE BODY TURNS TO WHERE THE CAMERA LOOKS ▓▒░
// The owner, 5 Dec (to Battlemage): "when I rotate the mouse around, my avatar rotates with it, and what I want instead
// is the way it was before: I would see myself when I rotated around, and my avatar would stay." Since 30 Nov (52467518)
// a body holding a combat spell turned to the camera's heading even standing still (a shooter's stance), so with the
// fire spell in hand, turning the view (mouse-look, or the right-button hold with a free mouse) turned him. Now, standing
// still, the view orbits around him and the body stays; it takes the camera's heading when it moves on its directional
// legs (armed: it faces the aim and its legs go the way it walks, 30 Nov) and while it casts (the throw goes where he aims).

// Anorak, 5 Dec 21:1x, after the owner found the cause ('it's weird that there are two different paradigms for how my
// avatar runs and turns... I'll let you call that'): ONE way of moving and turning everywhere. Holding a combat spell
// no longer changes how the body turns while it moves: it faces the way it walks, as unarmed. Facing the aim while
// moving (and walking sideways and backwards on the directional legs) is a named setting, 'Lock on to the aim'
// (Settings > Controls), off by default. Casting still turns the body to the throw: the bolt leaves the hand where
// he aims; that is the cast, not a way of moving.

export interface BodyFacingState {
  /** Holding a combat spell or the gun (combat-stance armedWeapon). */
  armed: boolean
  /** The 'Lock on to the aim' setting (off by default). */
  lockOn: boolean
  /** Its directional walk clips are ready (it can face the aim and walk sideways). */
  directionalClips: boolean
  moving: boolean
  casting: boolean
}

/** Whether the body turns to where the camera looks this frame. */
export function bodyFacesAim(s: BodyFacingState): boolean {
  return s.armed && ((s.lockOn && s.directionalClips && s.moving) || s.casting)
}

/** Whether the legs walk sideways and backwards under a body that faces the aim (the directional clips). */
export function legsStrafe(s: Pick<BodyFacingState, 'armed' | 'lockOn' | 'directionalClips'>): boolean {
  return s.armed && s.lockOn && s.directionalClips
}
