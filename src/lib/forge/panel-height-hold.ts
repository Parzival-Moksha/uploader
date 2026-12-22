/**
 * The body keeps its height while a menu or a panel is open over the third-person view (Tyler, 19 Dec: standing up
 * high, opening Character, the Spellbook, the World menu or the main menu dropped the avatar to the ground under it).
 *
 * Every panel that registers a UI layer (useUILayer) moves the input to 'ui-focused', and the agent windows to
 * 'agent-focus'; both remember the camera mode under them in `_previousCameraState`. Out of third person the avatar
 * used to be set on the terrain each frame, which is right for orbit and noclip (nothing walks it there), but a panel
 * over third person is only a pause: the body stays where it stood, on a roof, a stair or a crafted floor.
 */
export function panelHoldsBodyHeight(input: { inputState: string; _previousCameraState: string | null }): boolean {
  if (input.inputState !== 'ui-focused' && input.inputState !== 'agent-focus') return false
  // A panel opened over a brush or a placement that had handed the camera back to the avatar remembers that state.
  const under = input._previousCameraState
  return under === 'third-person' || under === 'placement' || under === 'paint'
}

type InputSnapshot = { inputState: string; _previousCameraState: string | null }

/** Third person walks the avatar: the mode itself, or a placement or a brush that handed the camera back to it. */
export function isThirdPersonInput(input: InputSnapshot): boolean {
  return input.inputState === 'third-person'
    || ((input.inputState === 'placement' || input.inputState === 'paint') && input._previousCameraState === 'third-person')
}

export type AvatarFrame = 'walk' | 'hold' | 'terrain'

/**
 * What the avatar's frame does with its height, from ONE input snapshot: 'walk' (third person: solids, jump, gravity),
 * 'hold' (a panel over third person: stays where it stood) or 'terrain' (orbit, noclip: set on the ground under it).
 * PlayerAvatar takes both its walking check and the hold from the same render's snapshot; mixing the render's
 * snapshot with a live read made the frame after a menu's close neither walk nor hold, and he dropped (Merge Kid).
 */
export function avatarFrameFor(input: InputSnapshot): AvatarFrame {
  if (isThirdPersonInput(input)) return 'walk'
  return panelHoldsBodyHeight(input) ? 'hold' : 'terrain'
}
