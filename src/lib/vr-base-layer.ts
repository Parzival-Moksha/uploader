/** The installed Three selects XRProjectionLayer merely because renderState.layers exists. On the owner's Windows
 * Link run this completed setup but delivered ZERO native XR callbacks; the official XRWebGLLayer sample
 * worked. Hide that one feature check during setup, so Three builds its own normal WebGL base layer.
 * Keep the actual branded XRSession and XRRenderState receivers; restore the descriptor even on failure. */
export async function withVrBaseLayer<T>(session: XRSession, enabled: boolean, setup: () => Promise<T>): Promise<T> {
  if (!enabled || session.renderState.layers === undefined) return setup()
  const descriptor = Object.getOwnPropertyDescriptor(session, 'renderState')
  const state = session.renderState
  const view = new Proxy(state, {
    get(target, key) { return key === 'layers' ? undefined : Reflect.get(target, key, target) },
  })
  Object.defineProperty(session, 'renderState', { configurable: true, get: () => view })
  try {
    return await setup()
  } finally {
    if (descriptor) Object.defineProperty(session, 'renderState', descriptor)
    else Reflect.deleteProperty(session, 'renderState')
  }
}
