// Official one-press CLI installer metadata for the three desktop-paired coding apps: Claude Code, Codex, Antigravity.
// Pure and browser-safe (zero fs/child_process imports): both the page UI and the server installer read the same specs,
// so what the user sees before pressing Install matches the exact official installer URL and target path that runs.

import { agyLogin, signInGuide, type System } from './install-guides'

export type InstallableCliId = 'claude' | 'codex' | 'gemini'

export const INSTALLABLE_CLI_IDS: readonly InstallableCliId[] = ['claude', 'codex', 'gemini']

export function isInstallableCliId(value: unknown): value is InstallableCliId {
  return value === 'claude' || value === 'codex' || value === 'gemini'
}

export interface DesktopAppInfo {
  /** Whether the desktop app was detected on this computer. */
  found: boolean
  /** Plain human label, e.g. "Claude desktop app". Never contains filesystem paths. */
  label: string
}

export type DesktopAppReport = Record<InstallableCliId, DesktopAppInfo>

export const DESKTOP_APP_LABELS: Record<InstallableCliId, string> = {
  claude: 'Claude desktop app',
  codex: 'Codex desktop app',
  gemini: 'Antigravity desktop app',
}

export interface CliInstallSpec {
  id: InstallableCliId
  cliLabel: string
  desktopLabel: string
  maker: string
  /** Official HTTPS installer script URL from the maker. */
  scriptUrl: string
  /** Human-readable install path on this OS. */
  destination: string
  /** Exact command preview shown to the person before they press Install. */
  commandPreview: string
  /** One-line explanation of what will be installed. */
  willInstall: string
  /** Plain instruction for the sign-in step the person does themselves after install. */
  signInStep: string
  /** Copyable command for the person to run in their own terminal to sign in. */
  signInLine: string
}

const SPECS: Record<InstallableCliId, {
  cliLabel: string
  desktopLabel: string
  maker: string
  windows: { scriptUrl: string; destination: string; commandPreview: string }
  unix: { scriptUrl: string; destination: string; commandPreview: string }
}> = {
  claude: {
    cliLabel: 'Claude Code CLI',
    desktopLabel: DESKTOP_APP_LABELS.claude,
    maker: 'Anthropic',
    windows: {
      scriptUrl: 'https://claude.ai/install.ps1',
      destination: '%USERPROFILE%\\.local\\bin\\claude.exe',
      commandPreview: 'irm https://claude.ai/install.ps1 | iex',
    },
    unix: {
      scriptUrl: 'https://claude.ai/install.sh',
      destination: '~/.local/bin/claude',
      commandPreview: 'curl -fsSL https://claude.ai/install.sh | bash',
    },
  },
  codex: {
    cliLabel: 'Codex CLI',
    desktopLabel: DESKTOP_APP_LABELS.codex,
    maker: 'OpenAI',
    windows: {
      scriptUrl: 'https://chatgpt.com/codex/install.ps1',
      destination: '%LOCALAPPDATA%\\Programs\\OpenAI\\Codex\\bin\\codex.exe',
      commandPreview: 'irm https://chatgpt.com/codex/install.ps1 | iex',
    },
    unix: {
      scriptUrl: 'https://chatgpt.com/codex/install.sh',
      destination: '~/.local/bin/codex',
      commandPreview: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
    },
  },
  gemini: {
    cliLabel: 'Antigravity CLI',
    desktopLabel: DESKTOP_APP_LABELS.gemini,
    maker: 'Google',
    windows: {
      scriptUrl: 'https://antigravity.google/cli/install.ps1',
      destination: '%LOCALAPPDATA%\\agy\\bin\\agy.exe',
      commandPreview: 'irm https://antigravity.google/cli/install.ps1 | iex',
    },
    unix: {
      scriptUrl: 'https://antigravity.google/cli/install.sh',
      destination: '~/.local/bin/agy',
      commandPreview: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    },
  },
}

/** Exact sign-in command and plain sentence the person follows themselves after the CLI is installed. */
export function postInstallSignIn(id: InstallableCliId, system: System): { step: string; line: string } {
  const shell = system === 'windows' ? 'PowerShell' : system === 'mac' ? 'the Terminal app' : 'a terminal'
  if (id === 'claude') {
    return {
      step: `Now sign in yourself: open ${shell}, paste this line, and finish signing in when Claude opens.`,
      line: signInGuide('claude', system).line,
    }
  }
  if (id === 'codex') {
    return {
      step: `Now sign in yourself: open ${shell}, paste this line, and sign in with your ChatGPT account.`,
      line: signInGuide('codex', system).line,
    }
  }
  return {
    step: `Now sign in yourself: open ${shell}, paste this line, choose Google OAuth, and sign in on the page it opens.`,
    line: agyLogin(system),
  }
}

export function cliInstallSpec(id: InstallableCliId, system: System): CliInstallSpec {
  const entry = SPECS[id]
  const osSpec = system === 'windows' ? entry.windows : entry.unix
  const signIn = postInstallSignIn(id, system)
  return {
    id,
    cliLabel: entry.cliLabel,
    desktopLabel: entry.desktopLabel,
    maker: entry.maker,
    scriptUrl: osSpec.scriptUrl,
    destination: osSpec.destination,
    commandPreview: osSpec.commandPreview,
    willInstall: `Runs ${entry.maker}'s official installer (${osSpec.scriptUrl}) to install ${entry.cliLabel} into ${osSpec.destination}. You sign in yourself afterwards.`,
    signInStep: signIn.step,
    signInLine: signIn.line,
  }
}

/** Plain sentence when the desktop app is detected on this machine, but its CLI is not installed yet. */
export function desktopDetectedLine(id: InstallableCliId): string {
  const entry = SPECS[id]
  return `${entry.desktopLabel} found. The Oasis needs ${entry.cliLabel} to run agents.`
}
