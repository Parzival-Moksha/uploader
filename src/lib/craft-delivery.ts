import { CRAFT_INTERRUPT_MARKER, CRAFT_TIME_MARKER } from './craft-limits'

type Controller = ReadableStreamDefaultController<Uint8Array>

// Keep already-produced geometry when a CLI exits or an upstream HTTP read fails.
// The browser asks for an in-band terminal marker so Next can flush its HTTP pipe.
// Raw readers still receive a rejection, after the last queued chunk is taken.
export function craftDelivery(markInterruption: boolean) {
  let failed = false
  const strategy = { highWaterMark: 1 }
  return {
    strategy,
    pull(controller: Controller) {
      // With this high water mark, pull runs only when the queue is empty.
      if (failed) controller.error(new Error('Craft interrupted'))
    },
    // The local time budget is a normal end, even if it aborted a pending read.
    finishAtLimit(controller: Controller) {
      if (markInterruption) controller.enqueue(new TextEncoder().encode(CRAFT_TIME_MARKER))
      controller.close()
    },
    interrupt(controller: Controller) {
      if (markInterruption) {
        controller.enqueue(new TextEncoder().encode(CRAFT_INTERRUPT_MARKER))
        controller.close()
      } else if (controller.desiredSize === strategy.highWaterMark) {
        // A pending read needs an immediate rejection. There may be no more pulls.
        controller.error(new Error('Craft interrupted'))
      } else {
        failed = true
      }
    },
  }
}
