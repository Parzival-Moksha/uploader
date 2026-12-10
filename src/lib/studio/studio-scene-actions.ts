export interface SceneActionKey { key: string; code?: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isComposing?: boolean; repeat?: boolean }
export interface SceneActionTarget { key: string; disabled?: boolean }
export interface SceneActionStep { focus: string | null; press: string | null; consume: boolean; close?: boolean }

/** Native focus stays in the keystroke capture; the scene paints this button focus. */
export function sceneActionKey(event: SceneActionKey, focus: string | null, actions: readonly SceneActionTarget[], useCode = 'KeyE'): SceneActionStep | null {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null
  if (focus !== null && event.code === useCode) return { focus: event.repeat ? focus : null, press: null, consume: true, close: !event.repeat }
  const enabled = actions.filter(action => !action.disabled).map(action => action.key)
  if (event.key === 'Tab') {
    const order: Array<string | null> = [null, ...enabled]
    const at = Math.max(0, order.indexOf(focus))
    return { focus: order[(at + (event.shiftKey ? -1 : 1) + order.length) % order.length], press: null, consume: true }
  }
  if (focus !== null && (event.key === 'Enter' || event.key === ' ')) {
    return { focus, press: !event.repeat && enabled.includes(focus) ? focus : null, consume: true }
  }
  if (focus !== null && (event.key.length === 1 || /^(Arrow|Backspace|Delete|Home|End|Page)/.test(event.key))) return { focus: null, press: null, consume: false }
  return null
}
