// Opening something of his in a program of this computer, on his click: a page, a link, a folder. A program that is not
// there (a Linux PC without xdg-open) says so in an event after spawn has returned: a try around it misses that, and with
// nobody listening it ends the engine (Hacker 2049). Tested: src/lib/__tests__/agent-engine-dead-program.test.ts.
import { spawn } from 'node:child_process';

/** Starts it on its own and settles once it runs. Rejects with a line for him when it does not. */
export function openProgram(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const no = (e) => reject(new Error(`it did not open: ${e.code === 'ENOENT' ? `${command} is not on this computer` : e.message}`));
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', ...options });
      child.on('error', no);
      child.once('spawn', resolve);
      child.unref();
    } catch (e) { no(e); }
  });
}
