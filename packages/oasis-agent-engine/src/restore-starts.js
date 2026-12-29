import { setTimeout as delay } from 'node:timers/promises';

export const RESTORE_START_GAP_MS = 250;
export const RESTORE_IDENTITY_CHECK_MS = 30_000;

/** Pace restore starts while their journal replay can proceed independently. */
export class RestoreStarts {
  constructor({ wait = delay, now = () => performance.now() } = {}) {
    this.wait = wait;
    this.now = now;
    this.pending = [];
    this.nextStartAt = 0;
    this.running = null;
    this.wake = () => {};
  }

  add(id, start, prepare) {
    return new Promise((resolve, reject) => {
      const entry = { id, start, resolve, reject, ready: !prepare };
      this.pending.push(entry);
      this.wake(); // the loop below may be waiting on the ones before it, for as long as their turn takes
      if (prepare) {
        entry.preflight = Promise.resolve().then(prepare).then(
          (holder) => { entry.holder = holder; entry.ready = true; },
          (error) => { entry.error = error; entry.ready = true; },
        );
      }
    });
  }

  prefer(id) {
    const index = this.pending.findIndex((entry) => entry.id === id);
    if (index > 0) this.pending.unshift(...this.pending.splice(index, 1));
  }

  run(stopping) {
    if (!this.running) this.running = this.drain(stopping).finally(() => { this.running = null; });
    return this.running;
  }

  async drain(stopping) {
    while (this.pending.length) {
      if (stopping()) {
        for (const entry of this.pending.splice(0)) entry.resolve(null);
        return;
      }
      const ready = this.pending.findIndex((entry) => entry.ready);
      if (ready < 0) {
        await Promise.race([new Promise((resolve) => { this.wake = resolve; }), ...this.pending.map((entry) => entry.preflight)]);
        continue;
      }
      const waitMs = this.nextStartAt - this.now();
      if (waitMs > 0) {
        await this.wait(Math.ceil(waitMs));
        continue;
      }
      const [entry] = this.pending.splice(ready, 1);
      if (entry.error) { entry.reject(entry.error); continue; }
      try { entry.resolve(await entry.start(entry.holder)); }
      catch (error) { entry.reject(error); }
      // Declaring a holder isn't a launch, so it needn't consume a startup slot.
      if (!entry.holder) this.nextStartAt = this.now() + RESTORE_START_GAP_MS;
    }
  }
}

/** Reused PIDs and registrations for a different session cannot keep it held. */
export function stillHoldsRestoreSession(holder, registered, current) {
  if (registered && registered.sessionId !== holder.sessionId) return false;
  if (current?.name && !/^(claude|node)(\.exe)?$/i.test(current.name)) return false;
  if (holder.created && current?.created && current.created !== holder.created) return false;
  // Windows supplies an epoch stamp. Linux's start stamp is in clock ticks, so only compare it to a prior OS read.
  if (current?.created >= 1e12 && holder.registeredAt >= 1e12 && current.created > holder.registeredAt) return false;
  return true;
}
