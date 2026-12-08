import type { RootState } from '@react-three/fiber'
import type { WebXRManager } from 'three'

type XrLoop = Pick<WebXRManager, 'setAnimationLoop'>
type Step = (timestamp: number, runGlobalEffects: boolean, state: RootState, frame?: XRFrame) => void
const owners = new WeakMap<XrLoop, XRFrameRequestCallback>()

/** Use Three's ONE XR frame pump and explicitly connect it to Fiber's normal subscriber/render advance.
 * No window RAF, second session RAF loop, keyboard synthesis or manual eye rendering. The first real Quest
 * trace reached sessionstart with frameloop=always but never reached Fiber's first callback. */
export function installVrFrameBridge(xr: XrLoop, get: () => RootState, advance: Step, onError: (error: unknown) => void,
  onFrame?: (state: RootState) => void): () => void {
  let live = true
  let failed = false
  const loop: XRFrameRequestCallback = (timestamp, frame) => {
    if (!live || failed) return
    const state = get()
    try {
      onFrame?.(state)
      if (!state.gl.xr.isPresenting) return
      if (state.frameloop !== 'always') state.setFrameloop('always')
      advance(timestamp, true, state, frame)
    } catch (error) {
      // Three schedules its next frame AFTER this callback. Report and end the session cleanly instead of
      // throwing out of the callback and leaving a focused headset with a permanently stopped frame pump.
      failed = true
      onError(error)
    }
  }
  owners.set(xr, loop)
  xr.setAnimationLoop(loop)
  return () => {
    live = false
    if (owners.get(xr) === loop) { owners.delete(xr); xr.setAnimationLoop(null) }
  }
}

/** Offscreen agent pictures render and synchronously read pixels on the same context. Leave it to XR. */
export function vrAgentCaptureAllowed(xr: Pick<WebXRManager, 'isPresenting' | 'getSession'>): boolean {
  return !xr.isPresenting && !xr.getSession()
}
