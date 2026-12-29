#!/usr/bin/env node
// A browser of their own for your agents: opens the installed Chrome as a separate window with its own profile, and
// tells an agent program how to drive it (through the chrome-devtools-mcp tool). Your own Chrome is never touched.
// The guide: website/docs/user-guide/browser.md.
//
//   node scripts/agent-browser.mjs [address ...]        open it (with these pages, https or http)
//   node scripts/agent-browser.mjs --connect <program>  tell claude, codex, grok or agy about it, once
//   node scripts/agent-browser.mjs --disconnect <program>  take that out again
//   node scripts/agent-browser.mjs --config             print the entry to put into any other program yourself
//   node scripts/agent-browser.mjs --close              close it
//
//   --port <n>       another port than 9226 (use the same one with --connect)
//   --profile <dir>  another profile folder than ~/.oasis-agent-browser
//   --chrome <file>  a Chrome that is not in its usual place
//   --headless       no window (tests)
//
// What keeps you safe here is the separate profile: agents see only what you sign in to in that window. The port has
// no password, so while the window is open every program on this computer can drive it, also in another person's
// account. It listens on 127.0.0.1 only, Chrome keeps its sandbox, and no switch that weakens either is ever passed.
// The tool is downloaded once, checked against the hash below, into ~/.oasis/runtimes, and started from there by its
// full path. Never through npx: that looks into the agent's working folder first, and a folder from somebody else could
// bring its own program for it (Hacker, 26 Dec).
// Exit codes: 0 fine, 1 it did not work (the line says why), 2 a wrong command.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const PORT = 9226
/** Pinned by version and by npm's hash: a new version is read and tried before it goes in here. It is one package without dependencies. */
export const TOOL_VERSION = '1.17.0'
export const TOOL_INTEGRITY = 'sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg=='
const TOOL_FOLDER = 'chrome-devtools-mcp-'
/** The Oasis looks for a server of this name and tells the agent which browser it has. */
export const SERVER = 'chrome-devtools'

/** Next to ~/.oasis, not in it: nothing that copies the Oasis's own data takes these sign-ins along. */
export const profileDir = (home = os.homedir()) => path.join(home, '.oasis-agent-browser')

/** Where Chrome usually is. */
export function chromePlaces(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') {
    return [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
      .map(dir => path.win32.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  }
  if (platform === 'darwin') {
    return ['/Applications', path.posix.join(home, 'Applications')].map(dir => `${dir}/Google Chrome.app/Contents/MacOS/Google Chrome`)
  }
  return [...String(env.PATH || '').split(':').filter(Boolean).map(dir => `${dir}/google-chrome-stable`), '/opt/google/chrome/google-chrome']
}

export function chromeArgs({ profile, port = PORT, headless = false, urls = [] }) {
  return [
    `--user-data-dir=${profile}`,
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',             // nothing of a Google account's own Chrome comes in here
    '--disable-background-mode',  // the window closed = the port closed
    ...(headless ? ['--headless=new'] : []),
    ...urls,
  ]
}

/** A new profile starts with these: no offer to save a password, an address or a card, no signing in to Chrome itself. */
export const FIRST_PREFERENCES = {
  credentials_enable_service: false,
  credentials_enable_autosignin: false,
  profile: { password_manager_enabled: false },
  autofill: { profile_enabled: false, credit_card_enabled: false },
  signin: { allowed: false, allowed_on_next_startup: false },
}

export const toolDir = (home = os.homedir()) => path.join(home, '.oasis', 'runtimes', TOOL_FOLDER + TOOL_VERSION)
const TOOL_FILE = 'node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js'
/** What the agent programs start: a small file of ours next to the tool. */
export const toolStart = (home = os.homedir()) => path.join(toolDir(home), 'start.mjs')

/**
 * The tool itself starts programs by name, and Windows looks for those in the agent's working folder first: npm once a
 * day to look for a newer version (Hacker, 26 Dec), ffmpeg for a screen recording. The first is switched off, the
 * version is pinned anyway; the second switch tells Windows to leave the working folder out.
 */
export const START_FILE = `// Written by scripts/agent-browser.mjs of the Oasis; the reasons stand there.
process.env.CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS = '1'
process.env.NoDefaultCurrentDirectoryInExePath = '1'
await import('./${TOOL_FILE}')
`

/** npm installs exactly what a lockfile names and refuses anything with another hash. */
export function toolLock() {
  const dependencies = { 'chrome-devtools-mcp': TOOL_VERSION }
  return {
    'package.json': { name: 'oasis-agent-browser', private: true, dependencies },
    'package-lock.json': {
      name: 'oasis-agent-browser',
      lockfileVersion: 3,
      requires: true,
      packages: {
        '': { name: 'oasis-agent-browser', dependencies },
        'node_modules/chrome-devtools-mcp': {
          version: TOOL_VERSION,
          resolved: `https://registry.npmjs.org/chrome-devtools-mcp/-/chrome-devtools-mcp-${TOOL_VERSION}.tgz`,
          integrity: TOOL_INTEGRITY,
        },
      },
    },
  }
}

/** This Node by its full path; by the address that stays the same over updates, where there is one (Homebrew, Linux). */
export function nodePath(exe = process.execPath, places = ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']) {
  if (process.platform === 'win32') return exe
  const same = place => { try { return fs.realpathSync(place) === fs.realpathSync(exe) } catch { return false } }
  return places.find(same) || exe
}

/** How an agent program starts the tool: two full paths, so nothing in the agent's working folder can take its place. */
export function toolCommand({ port = PORT, home = os.homedir(), node = nodePath() } = {}) {
  return [node, toolStart(home), `--browserUrl=http://127.0.0.1:${port}`, '--redactNetworkHeaders', '--no-usage-statistics', '--no-performance-crux']
}

export function configEntry(options) {
  const [command, ...args] = toolCommand(options)
  return { mcpServers: { [SERVER]: { command, args } } }
}

/** The programs that can be told by their own command, and the file each keeps it in. */
export const PROGRAMS = {
  claude: { name: 'Claude Code', add: ['mcp', 'add', '--scope', 'user', SERVER, '--'], remove: ['mcp', 'remove', '--scope', 'user', SERVER], file: (home, env) => env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(home, '.claude.json') },
  codex: { name: 'Codex', add: ['mcp', 'add', SERVER, '--'], remove: ['mcp', 'remove', SERVER], file: (home, env) => path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml') },
  grok: { name: 'Grok', add: ['mcp', 'add', '--scope', 'user', SERVER, '--'], remove: ['mcp', 'remove', '--scope', 'user', SERVER], file: (home, env) => path.join(env.GROK_HOME || path.join(home, '.grok'), 'config.toml') },
  agy: { name: 'Antigravity', add: ['mcp', 'add', SERVER, '--'], remove: ['mcp', 'remove', SERVER], file: home => path.join(home, '.gemini', 'config', 'mcp_config.json') },
}

/**
 * What a program's settings file says about the server: 'none'; 'ours', exactly this command; 'old', put in by this
 * script but for another port, tool version, start file or Node; 'other', somebody else's.
 */
export function entryIn(text, command = toolCommand()) {
  let body = null
  try {
    const entry = JSON.parse(text)?.mcpServers?.[SERVER]
    if (entry) body = JSON.stringify(entry)
  } catch {
    const lines = String(text || '').split(/\r?\n/)
    const start = lines.findIndex(line => new RegExp(`^\\s*\\[mcp_servers\\.["']?${SERVER}["']?\\]`).test(line))
    if (start >= 0) {
      const rest = lines.slice(start + 1)
      const end = rest.findIndex(line => /^\s*\[/.test(line))
      body = rest.slice(0, end < 0 ? undefined : end).join('\n')
    }
  }
  if (body === null) return 'none'
  // A backslash is written once or twice, depending on the file: both sides are compared with plain slashes.
  const plain = value => value.replace(/\\+/g, '/')
  const has = word => [`"${plain(word)}"`, `'${plain(word)}'`].some(quoted => plain(body).includes(quoted))
  if (command.every(has)) return 'ours'
  return plain(body).includes(`/.oasis/runtimes/${TOOL_FOLDER}`) ? 'old' : 'other'
}

/** One line for cmd.exe, every word that needs it in quotes; null when a word cannot be written safely. */
export function cmdLine(words) {
  if (words.some(word => /["%!\r\n]/.test(word))) return null
  return words.map(word => /^[\w@.:/\\=-]+$/.test(word) ? word : `"${word}"`).join(' ')
}

export function parseArgs(argv) {
  const out = { do: 'open', port: PORT, profile: null, chrome: null, headless: false, program: null, urls: [] }
  const doing = word => {
    if (out.do !== 'open') throw new Error('One thing at a time: --connect, --disconnect, --config or --close.')
    out.do = word
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (!next || next.startsWith('--')) throw new Error(`${arg} needs a value.`)
      return next
    }
    if (arg === '--connect') { doing('connect'); out.program = value().toLowerCase() }
    else if (arg === '--disconnect') { doing('disconnect'); out.program = value().toLowerCase() }
    else if (arg === '--config') doing('config')
    else if (arg === '--close') doing('close')
    else if (arg === '--help' || arg === '-h') doing('help')
    else if (arg === '--headless') out.headless = true
    else if (arg === '--profile') out.profile = path.resolve(value())
    else if (arg === '--chrome') out.chrome = path.resolve(value())
    else if (arg === '--port') {
      out.port = Number(value())
      if (!Number.isInteger(out.port) || out.port < 1024 || out.port > 65535) throw new Error('--port needs a number from 1024 to 65535.')
      if (out.port === 9222) throw new Error('Not 9222: that is the port every guide names, so other tools look there first. Leave --port out for 9226.')
    } else if (/^https?:\/\/[^\s]+$/i.test(arg)) out.urls.push(arg)
    // Everything else is refused, so no other switch reaches Chrome through here.
    else throw new Error(`I don't know "${arg}". An address starts with https:// or http://.`)
  }
  if (out.program && !Object.hasOwn(PROGRAMS, out.program)) {
    throw new Error(`I can tell ${Object.keys(PROGRAMS).join(', ')}. For another program: --config prints the entry.`)
  }
  return out
}

const say = line => console.log(line)
const wait = ms => new Promise(done => setTimeout(done, ms))

/** The browser that answers on the port: its own address (new at every start), or null. */
async function answering(port) {
  let timer
  try {
    // A timer of its own: a port that takes the call and says nothing must not end the script half way.
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no answer')), 1500) })
    const ask = async () => (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })).json()
    return String((await Promise.race([ask(), late])).webSocketDebuggerUrl || 'unknown')
  } catch { return null } finally { clearTimeout(timer) }
}

/** Written at every start: which running browser is the one this script opened. */
const noteFile = profile => path.join(profile, 'opened-by-the-oasis.json')
function opened(profile) {
  try { return JSON.parse(fs.readFileSync(noteFile(profile), 'utf8')).browser } catch { return null }
}

const STRANGER = port => `A browser this script did not open answers on 127.0.0.1:${port}. If it is not one you set up for your agents yourself, close it first: your agents would drive that one.`

async function open({ port, profile, chrome, headless, urls }) {
  const running = await answering(port)
  if (running) {
    if (running !== opened(profile)) { say(STRANGER(port)); return 1 }
    say(`The agents' Chrome is already open (127.0.0.1:${port}).`)
    if (urls.length) say('Open further pages in its window, or let an agent do it.')
    return 0
  }
  const exe = chrome || chromePlaces().find(file => fs.existsSync(file))
  if (!exe || !fs.existsSync(exe)) {
    say('Google Chrome is not in its usual place. Get it from google.com/chrome, or name the file with --chrome.')
    return 1
  }
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 })
  const preferences = path.join(profile, 'Default', 'Preferences')
  if (!fs.existsSync(preferences)) {
    fs.mkdirSync(path.dirname(preferences), { recursive: true, mode: 0o700 })
    fs.writeFileSync(preferences, JSON.stringify(FIRST_PREFERENCES), { mode: 0o600 })
  }
  let ended = null
  const child = spawn(exe, chromeArgs({ profile, port, headless, urls }), { detached: true, stdio: 'ignore' })
  child.on('error', error => { ended = error.message })
  child.on('exit', code => { ended = `it ended at once (${code})` })
  child.unref()
  // By the clock: a slow computer's first start gets its time, a silent program on the port does not hold us up.
  const began = Date.now()
  let told = false
  while (Date.now() - began < 30000) {
    const browser = await answering(port)
    if (browser) {
      fs.writeFileSync(noteFile(profile), JSON.stringify({ browser }), { mode: 0o600 })
      say(`The agents' Chrome is open: 127.0.0.1:${port}, its own profile in ${profile}.`)
      say('Sign in there only to what your agents may use: no wallet, no saved passwords, not your main accounts.')
      say('While it is open, every program on this computer can drive it, also in another person\'s account. Close it when the work is done.')
      return 0
    }
    if (ended && Date.now() - began > 2000) break
    if (!told && Date.now() - began > 5000) { told = true; say('Waiting for Chrome ...') }
    await wait(250)
  }
  // The one started here goes again: without its port it is of no use, and --close would not find it.
  if (!ended) child.kill()
  say(`Chrome did not answer on 127.0.0.1:${port}${ended ? `: ${ended}` : ''}. If a window with this profile is already open, close it and run this again.`)
  return 1
}

async function close({ port, profile }) {
  const running = await answering(port)
  if (!running) { say('It is not open.'); return 0 }
  if (running !== opened(profile)) { say(`${STRANGER(port)} I leave it alone.`); return 1 }
  if (typeof WebSocket === 'undefined') { say('This Node.js is too old to do it from here: close its window (on a Mac: quit it with Cmd+Q).'); return 1 }
  const socket = new WebSocket(running)
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
  socket.onerror = () => {}
  for (let i = 0; i < 40; i++) {
    await wait(250)
    if (!await answering(port)) { say('Closed. Its sign-ins stay in its profile for the next time.'); return 0 }
  }
  say('It did not close: close its window by hand.')
  return 1
}

/**
 * Runs npm or an agent program by its name, in a folder of ours and never in the one this was started from: cmd looks
 * for a program in the current folder first, npm reads an .npmrc there.
 */
function run(words, { cwd, env = {} }) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(npm_|pnpm_|INIT_CWD$)/i.test(key)))
  const options = { cwd, env: { ...clean, ...env, NoDefaultCurrentDirectoryInExePath: '1' }, encoding: 'utf8', timeout: 180000 }
  if (process.platform !== 'win32') return spawnSync(words[0], words.slice(1), options)
  const line = cmdLine(words)
  if (!line) return { error: new Error('A folder name here holds a character that cannot be passed on (one of " % !).') }
  return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { ...options, windowsHide: true, windowsVerbatimArguments: true })
}
const why = done => `${done.stderr || ''}${done.stdout || ''}${done.error ? done.error.message : ''}`.trim().split(/\r?\n/).slice(0, 4).join('\n')

/** The tool in its own folder, downloaded once, and its start file as it stands above. True when both are there. */
function fetchTool() {
  const whole = () => fs.existsSync(path.join(toolDir(), TOOL_FILE))
  const startFile = folder => {
    const file = path.join(folder, 'start.mjs')
    let now = null
    try { now = fs.readFileSync(file, 'utf8') } catch { /* not there yet */ }
    if (now !== START_FILE) fs.writeFileSync(file, START_FILE)
  }
  if (whole()) {
    try { startFile(toolDir()); return true } catch (error) { console.error(`Its start file could not be written: ${error.message}`); return false }
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 20 || (major === 20 && minor < 19) || major === 21 || (major === 22 && minor < 12)) {
    console.error(`The browser tool needs a newer Node.js (20.19, 22.12 or later; this is ${process.versions.node}).`)
    return false
  }
  console.error('Fetching the browser tool, once ...')
  const staging = `${toolDir()}.part-${process.pid}`
  try {
    fs.mkdirSync(staging, { recursive: true })
    for (const [name, content] of Object.entries(toolLock())) fs.writeFileSync(path.join(staging, name), JSON.stringify(content, null, 2))
    const done = run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: staging })
    if (done.status !== 0) { console.error(`It did not arrive.\n${why(done)}`); return false }
    startFile(staging)
    // Into place only when it is whole. Another run may have been first: then that one counts.
    try { fs.renameSync(staging, toolDir()) } catch (error) { if (!whole()) throw error }
    startFile(toolDir())
    return whole()
  } catch (error) {
    console.error(`It could not be put in place: ${error.message}`)
    return false
  } finally {
    fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

/** A program's settings: the file, what it says now, and how to run the program so that it uses that very file. */
function settingsOf(program, command) {
  const file = PROGRAMS[program].file(os.homedir(), process.env)
  const folder = path.dirname(file)
  return {
    file,
    now: () => { try { return entryIn(fs.readFileSync(file, 'utf8'), command) } catch { return 'none' } },
    // Codex on Windows finds the home folder past USERPROFILE: it is told the very folder looked at here.
    tell: words => {
      if (program === 'codex') fs.mkdirSync(folder, { recursive: true })
      return run([program, ...words], { cwd: os.homedir(), env: program === 'codex' ? { CODEX_HOME: folder } : {} })
    },
  }
}

function connect({ program, port }) {
  const { name, add, remove } = PROGRAMS[program]
  const command = toolCommand({ port })
  const { file, now, tell } = settingsOf(program, command)
  const before = now()
  if (before === 'other') {
    say(`${name} already has a "${SERVER}" of its own in ${file}; I left it alone.`)
    say(`To use the agents' Chrome instead: ${program} mcp remove ${SERVER}, then run this again.`)
    return 1
  }
  if (!fetchTool()) return 1
  if (before === 'ours') { say(`${name} already knows the agents' Chrome (127.0.0.1:${port}).`); return 0 }
  if (before === 'old') tell(remove)
  const done = tell([...add, ...command])
  if (now() !== 'ours') {
    say(`${name} did not take it.`)
    if (why(done)) say(why(done))
    say('--config prints the entry to put in by hand.')
    return 1
  }
  say(`${name} knows the agents' Chrome now (${file}).`)
  say('An agent that is already awake finds it after its next start. Open the window first: node scripts/agent-browser.mjs')
  return 0
}

function disconnect({ program, profile }) {
  const { name, remove } = PROGRAMS[program]
  const { file, now, tell } = settingsOf(program, toolCommand())
  const before = now()
  if (before === 'other') { say(`The "${SERVER}" in ${file} is not from this script; I left it alone.`); return 1 }
  if (before === 'none') say(`${name} has no entry for the agents' Chrome.`)
  else {
    const done = tell(remove)
    if (now() !== 'none') {
      say(`${name} did not take it out of ${file}.`)
      if (why(done)) say(why(done))
      return 1
    }
    say(`${name} no longer knows the agents' Chrome. An agent that is awake forgets it at its next start.`)
  }
  if (fs.existsSync(profile)) say(`What you signed in to is still in ${profile}: close that Chrome (--close) and delete the folder to be rid of it.`)
  return 0
}

async function main() {
  let options
  try { options = parseArgs(process.argv.slice(2)) } catch (error) { say(error.message); return 2 }
  options.profile ||= profileDir()
  if (options.do === 'help') {
    const head = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1)
    say(head.slice(0, head.findIndex(line => !line.startsWith('//'))).map(line => line.replace(/^\/\/ ?/, '')).join('\n'))
    return 0
  }
  if (options.do === 'config') { if (!fetchTool()) return 1; say(JSON.stringify(configEntry(options), null, 2)); return 0 }
  if (options.do === 'connect') return connect(options)
  if (options.do === 'disconnect') return disconnect(options)
  if (options.do === 'close') return close(options)
  return open(options)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main()
}
