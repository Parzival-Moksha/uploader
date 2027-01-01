// ░▒▓ MAKE VIDEO STARTS AN AGENT — the prompt and the name (Anorak 6 Dec 12:23; the owner, a third time: "no script
// should do that. An agent should do that") ▓▒░
// The Studio's Make Video no longer sends a job to Tyler: it starts a build agent (engine buildAgent, Citizens) with
// Tyler's prompt (packages/tyler-studio/build_agent_prompt.md) filled from his press. Pure: tested.

/** The placeholders the prompt carries, all filled. */
export interface BuildPromptVars { TITLE: string; JOB: string; CLIP: string; SETTINGS: string; TY: string; STUDIO: string; OASIS: string; RUN?: string; HANDOFF?: string }

/** The prompt with every {NAME} filled; a placeholder left unknown stays as written (and is reported by missingVars). */
export function fillBuildPrompt(template: string, vars: BuildPromptVars): string {
  return template
    .replace(/^<!--[\s\S]*?-->\s*/, '') // the file's own note to Tyler, not for the agent
    .replace(/\{(TITLE|JOB|CLIP|SETTINGS|TY|STUDIO|OASIS|RUN|HANDOFF)\}/g, (original, name: keyof BuildPromptVars) => vars[name] ?? original)
}

/** Placeholders still in a filled prompt ({NAME} in capitals): none means it is ready to send. */
export function missingVars(prompt: string): string[] {
  return [...new Set([...prompt.matchAll(/\{([A-Z]{2,12})\}/g)].map(m => m[1]))]
}

/**
 * The job of a press, the same for the same clip and settings (Citizens, 6 Dec: the engine refuses a second agent on a
 * job that is running, so a double press makes one agent; another clip or other settings is a new job, in parallel).
 * Letters, digits and '-' only. `hash` is the caller's (the server's sha1 hex), so this stays free of node modules.
 */
export function studioBuildJob(clipName: string, stations: Record<string, unknown>, hash: (text: string) => string): string {
  const keys = Object.keys(stations).sort()
  const text = JSON.stringify([clipName, keys.map(key => [key, stations[key]])])
  return `studio-${hash(text).replace(/[^a-f0-9]/gi, '').slice(0, 12).toLowerCase()}`
}

/**
 * His settings for the agent's prompt: the job text's station lines (and the clip's length), without what the old
 * scripted job was told about files and placing results in the world (the owner, 6 Dec: its results go to its thread).
 */
export function studioBuildSettings(jobText: string): string {
  return jobText.split('\n').filter(line => line.trim() && !/^(STUDIO JOB|job:|clip:|output:|when done:|reply:|job file:)/.test(line)).join('\n')
}

/**
 * The build agent's name: 'Studio video <the clip's name> <HH:MM>', plain ASCII letters, digits and spaces (the engine
 * refuses anything else; accents lose their marks), at most 60 characters. The time keeps a second press with the same
 * clip from reading as the last one's twin (Citizens). 'Studio' first: the page stands it by the Make Video station.
 */
export function studioBuildTitle(clipPath: string, at: Date = new Date()): string {
  const base = (clipPath.split(/[\\/]/).pop() || '').replace(/\.[a-z0-9]{1,5}$/i, '')
  const plain = base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  return `Studio video ${(plain || 'clip').slice(0, 60 - 19).trim()} ${time}`
}
