import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LOCK_WAIT_MS = 5000;
export const LOCK_STALE_MS = 15_000;

export class MissionBusyError extends Error {}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sharingViolation = error => process.platform === 'win32' && ['EPERM', 'EBUSY'].includes(error.code);

// A reader on Windows can briefly prevent deletion. Only retry filesystem operations,
// never the callback: by release time its message may already be on disk.
async function retrySharing(operation) {
  for (let attempt = 0; ; attempt++) {
    try { return operation(); }
    catch (error) {
      if (!sharingViolation(error) || attempt >= 4) throw error;
      await pause(10 * (attempt + 1));
    }
  }
}

async function cleanup(remove) {
  try { await retrySharing(remove); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function release(directory, token) {
  if (token) await cleanup(() => fs.unlinkSync(path.join(directory, token)));
  // A concurrent reaper may already have removed the empty directory. Never
  // remove a successor's token, even if it arrived during the retry delay.
  try { await cleanup(() => fs.rmdirSync(directory)); }
  catch (error) { if (error.code !== 'ENOTEMPTY') throw error; }
}

function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

// True means we can try publishing. A directory is published already populated,
// so an empty one is left over from release, never a writer still starting up.
async function available(lock, staleMs) {
  const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
  if (!stat) return true;
  const old = Date.now() - stat.mtimeMs > staleMs;
  if (stat.isFile() && stat.size === 0) {
    // Older versions used an empty file. unlink cannot remove a new directory.
    if (!old) return false;
    await cleanup(() => fs.unlinkSync(lock));
    return true;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid mission lock');
  const files = fs.readdirSync(lock);
  if (files.length) {
    const owner = /^([1-9]\d*)-[A-Za-z0-9]{6}$/.exec(files[0]);
    if (files.length !== 1 || !owner || !old) return false;
    const token = fs.lstatSync(path.join(lock, files[0]));
    // PIDs can be reused after a reboot. Date the exact token, since the
    // directory may have changed owners since lstat. Allow for uptime rounding.
    const beforeBoot = token.mtimeMs < Date.now() - os.uptime() * 1000 - 5000;
    if (!token.isFile() || (token.size === 0 && !beforeBoot && alive(Number(owner[1])))) return false;
  }
  await release(lock, files[0]);
  return true;
}

// Stage only for the rename. A process killed while waiting leaves nothing behind.
async function publish(lock) {
  const staging = fs.mkdtempSync(path.join(path.dirname(lock), '.mission-lock-'));
  const token = process.pid + '-' + staging.slice(-6);
  let published = false;
  try {
    fs.writeFileSync(path.join(staging, token), '', { flag: 'wx' });
    // Only the rename races other writers. Missing staging paths must surface.
    try { fs.renameSync(staging, lock); }
    catch (error) {
      if (['EEXIST', 'ENOTEMPTY', 'ENOENT'].includes(error.code) || sharingViolation(error)) return null;
      throw error;
    }
    published = true;
    return token;
  } finally {
    if (!published) await release(staging, token);
  }
}

/** One writer across Send, Done and me.mjs. A slow live writer must never be evicted by age alone. */
export async function withMissionLock(file, fn, { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS } = {}) {
  const lock = `${file}.lock`;
  const until = Date.now() + waitMs;
  let token;
  try {
    for (;;) {
      const free = await available(lock, staleMs).catch(error => {
        if (error.code === 'ENOENT') return true; // released during inspection
        if (sharingViolation(error)) return false;
        throw error;
      });
      if (free) token = await publish(lock);
      if (token) break;
      const left = until - Date.now();
      if (left <= 0) throw new MissionBusyError(`the mission ${path.basename(file)} is being written by someone else: try again in a moment`);
      await pause(Math.min(left, 20 + Math.floor(Math.random() * 40)));
    }
    // Mark this exact token finished before closing it. Even if deletion stays
    // blocked, a later reaper can recover it while this process is still alive.
    const fd = await retrySharing(() => fs.openSync(path.join(lock, token), 'r+'));
    try { return await fn(); }
    finally {
      try { fs.writeSync(fd, '1'); }
      catch (error) { console.warn('Mission lock completion marker failed:', error.code); }
      try { fs.closeSync(fd); }
      catch (error) { console.warn('Mission lock close failed:', error.code); }
    }
  } finally {
    try { if (token) await release(lock, token); }
    catch (error) {
      // Keep the actual write result (or its original error) even if cleanup failed.
      console.warn('Mission lock cleanup failed:', path.basename(file), error.code);
    }
  }
}
