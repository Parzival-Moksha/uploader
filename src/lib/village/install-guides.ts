// How a newcomer gets an AI program onto this computer: one short sentence and the exact line to paste, per system.
// The one place these lines are written; the first window, the summon window and the first quests all read it here, so
// they can never disagree again (0.9.1 said "paste this line" with no line, and PowerShell on a Mac).
//
// Every line was read on its maker's own page on 25 Dec 2026 (the page stands beside it). Read that page again before
// changing one; never write one from memory.
// Pure: no disk, no window (the page server and the browser both use it).

export type System = 'windows' | 'mac' | 'linux'
export type GuideId = 'claude' | 'codex' | 'grok' | 'gemini' | 'hermes' | 'opencode'

export interface Guide {
  /** One short sentence: where to paste it, and what comes after. */
  say: string
  /** Exactly what goes into the clipboard. */
  line: string
}

/**
 * The system the Oasis runs on, from its page server's process.platform; null until that is known. The browser is not
 * asked first: a phone that opens a Windows Oasis must get the Windows line (Anorakdev, 25 Dec).
 */
export function systemOf(platform: string): System
export function systemOf(platform?: string | null): System | null
export function systemOf(platform?: string | null): System | null {
  if (!platform) return null
  return platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'linux'
}

/** The system could be asked for and nobody can say it (a phone whose Oasis answers agent questions only at home). */
export type KnownSystem = System | 'unknown'

/** A phone, a tablet or a headset: no Oasis runs on one, so what it copies is pasted on another computer. An iPad calls itself a Mac. */
export function isHandheld(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent, touchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints || 0): boolean {
  return /Android|iPhone|iPad|iPod|Mobile|Quest/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1)
}

/** This browser's own system, for when the Oasis's page server will not say its own; a handheld's is never the Oasis's. */
export function browserSystem(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent, touchPoints?: number): System | null {
  if (isHandheld(userAgent, touchPoints)) return null
  return /Windows/i.test(userAgent) ? 'windows' : /Mac OS X|Macintosh/i.test(userAgent) ? 'mac' : /Linux|X11/i.test(userAgent) ? 'linux' : null
}

/** What a card says for the moment before the Oasis has told which system it runs on. */
export const LINE_COMING = 'One moment. The line to paste will appear here.'
/** What a card says when nobody can tell which line is right. */
export const SET_UP_THERE = 'Set this up on the computer the Oasis runs on. The line to paste is shown there.'
/** On another device neither the page server nor the engine answers: nobody looked, so never "not installed". */
export const LOOK_THERE = 'Look on the computer the Oasis runs on: it shows whether you have this, and the line to paste if not.'

const OPEN: Record<System, string> = { windows: 'PowerShell', mac: 'the Terminal app', linux: 'a terminal' }
/** `away`: read on a handheld, so the sentence begins with where to go (Anorakdev, 25 Dec). */
const open = (system: System, away: boolean) => `${away ? 'On your computer, open' : 'Open'} ${OPEN[system]}`

const INSTALL: Record<GuideId, { windows: string; unix: string; after: string; afterOnWindows?: string }> = {
  // code.claude.com/docs/en/setup. Its installer "doesn't change PATH itself" (docs/en/troubleshoot-install), so on a
  // fresh Windows or Mac the word `claude` is not found right after it. The line therefore starts Claude from the place
  // that page names, and the sign-in follows by itself.
  claude: {
    windows: 'irm https://claude.ai/install.ps1 | iex; & "$env:USERPROFILE\\.local\\bin\\claude.exe"',
    unix: 'curl -fsSL https://claude.ai/install.sh | bash && ~/.local/bin/claude',
    after: 'paste this line, and sign in when Claude starts.',
  },
  // github.com/openai/codex, "Installing and running Codex CLI". No Node.js needed. It asks "Start Codex now?" at its end.
  // For 0.9.2 only (Anorakdev, 26 Dec): 0.9.1's engine looks for codex on the PATH it was started with, and OpenAI's
  // installer uses a folder of its own. On Windows npm's line is kept, as 0.9.1 had it: npm's folder is normally on the
  // PATH wherever the Oasis's Node.js is. codex.cmd, because PowerShell refuses codex.ps1. On a Mac or Linux npm often
  // needs administrator rights, so there OpenAI's line stays, and since opening the Oasis again leaves a running engine
  // alone (oasis.mjs: "already running"), the computer is restarted.
  codex: {
    windows: 'npm.cmd install -g @openai/codex; codex.cmd login',
    unix: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
    after: 'paste this line, answer y to start Codex, and sign in. Then restart the computer and open the Oasis again.',
    afterOnWindows: 'paste this line, and sign in on the page it opens.',
  },
  // The older of xAI's two installers, on purpose (Anorakdev, 26 Dec): it brings Grok 1.0.x, the build tried with this
  // release's engine, which keeps "Ask first" there on fresh settings (Harness Parity, 26 Dec, with a stand-in model).
  // Hustler ran these lines on GitHub's clean Windows, Mac and Linux, and each found grok in a new window (25 Dec).
  // Signing in was not tried. The newer installer comes with the next full release.
  grok: {
    windows: 'irm https://x.ai/cli/install.ps1 | iex',
    unix: 'curl -fsSL https://x.ai/cli/install.sh | bash',
    after: 'paste this line, then type grok in a new window and sign in.',
  },
  // antigravity.google/download, "Antigravity CLI". On a Mac its installer leaves zsh's PATH alone and says so at its end
  // (GitHub's clean Mac, Hustler, 25 Dec: "command not found: agy" in a new window), so like Claude it is started from its
  // folder. On Windows a new window finds it.
  gemini: {
    windows: 'irm https://antigravity.google/cli/install.ps1 | iex',
    unix: 'curl -fsSL https://antigravity.google/cli/install.sh | bash && ~/.local/bin/agy',
    after: 'paste this line, and sign in with Google when Antigravity starts.',
    afterOnWindows: 'paste this line, then type agy in a new window and sign in with Google.',
  },
  // github.com/NousResearch/hermes-agent, "Hermes CLI". The installer runs its own setup at the end.
  // The one long wait: under 3 minutes on GitHub's clean Linux, not finished after 12 on its clean Windows, where a window
  // closed halfway left no hermes behind (Hustler, 25 Dec).
  hermes: {
    windows: 'iex (irm https://hermesagent.com/install.ps1)',
    unix: 'curl -fsSL https://hermesagent.com/install.sh | bash',
    after: 'paste this line, and answer the questions it asks.',
    afterOnWindows: 'paste this line and leave the window open. It can take 15 minutes or more; its questions come at the end.',
  },
  // opencode.ai/docs, "Install", and github.com/anomalyco/opencode. Its script is for a Unix shell and the page says
  // "Windows package managers are not supported", so on Windows its npm line is left. npm.cmd, because PowerShell refuses
  // npm.ps1 by its default policy (the owner's first install, 4 Dec). The old opencode-ai package is OpenCode 1.
  opencode: {
    windows: 'npm.cmd install -g @opencode/cli',
    unix: 'curl -fsSL https://opencode.ai/v2/install | bash',
    after: 'and paste this line.',
    afterOnWindows: 'and paste this line. It needs Node.js.',
  },
}

/** Not on this computer yet. */
export function installGuide(id: GuideId, system: System, away = false): Guide {
  const entry = INSTALL[id]
  const windows = system === 'windows'
  const after = (windows && entry.afterOnWindows) || entry.after
  return { say: `${open(system, away)}${after.startsWith('and ') ? ' ' : ', '}${after}`, line: windows ? entry.windows : entry.unix }
}

/**
 * A program's name as it is typed. npm lays down name.ps1 beside name.cmd, and a fresh PowerShell refuses the .ps1
 * ("running scripts is disabled": opencode on GitHub's clean Windows, Hustler; codex and claude the same way, Merge Goat,
 * 25 Dec). Naming the .cmd fails for whoever has the maker's own .exe; through cmd /c both are found.
 */
const typed = (system: System, words: string) => (system === 'windows' ? `cmd /c ${words}` : words)

/** On this computer, not signed in. Claude is started so that it is found with or without its folder on the PATH. */
export function signInGuide(id: 'claude' | 'codex' | 'grok', system: System, away = false): Guide {
  const line = id === 'codex' ? typed(system, 'codex login')
    : id === 'grok' ? grokLogin(system)
      : system === 'windows' ? `$env:Path += ";$env:USERPROFILE\\.local\\bin"; ${typed(system, 'claude')}` : 'env PATH="$HOME/.local/bin:$PATH" claude'
  return { say: `Almost there. ${open(system, away)}, paste this line and sign in.`, line }
}

/** Grok Build signs in with the person's own Grok account (xAI). */
export const grokLogin = (system: System) => typed(system, 'grok login')

/** What to type to sign in to Antigravity: found with or without its folder on the PATH, as Claude is. */
export const agyLogin = (system: System) => (system === 'windows' ? 'agy' : 'env PATH="$HOME/.local/bin:$PATH" agy')

/** What to type for OpenCode's own providers. */
export const openCodeLogin = (system: System) => typed(system, 'opencode auth login')
