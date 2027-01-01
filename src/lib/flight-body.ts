// The first-person flight camera sits at the visitor's eyes, which is inside the local body.
// Hide that body for the draw, then put its own visibility back. A headset never
// calls this with active. A fade does only while Present holds the eye.

export interface FlightBody {
  visible: boolean
}

let held: { body: FlightBody; visible: boolean } | null = null

/** Hide the local body for the flight-camera draw. Remembers what it was. A second call in the same frame does nothing. */
export function suppressLocalBodyForFlightFrame(body: FlightBody | null, active: boolean): void {
  if (held || !active || !body) return
  held = { body, visible: body.visible }
  body.visible = false
}

/** Landing, an interruption, the draw finishing, or the stage leaving: the body returns to the visibility it had. */
export function restoreLocalBodyAfterFlightFrame(): void {
  if (!held) return
  held.body.visible = held.visible
  held = null
}
