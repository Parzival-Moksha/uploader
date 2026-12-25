// ░▒▓ TOOL KINDS — what a tool call did, in a player's words, whichever app made it ▓▒░
// The owner, 24 Dec: Gina's row said "used 23 other tools". The row knew Claude's tool names only. The engine gives many
// calls of the other apps Claude's names (acp-tools.js: Read, Edit, Grep, Shell), the rest arrive as each app titles
// them: Antigravity titles a command with its whole command line, Codex says "Editing files", Grok "List C:/x". So a call
// is known by its name first, then by what it was given (a command, an MCP server), then by how its title begins.
// Pure, so it can be tested.

export interface ToolCall {
  name: string
  input?: Record<string, unknown>
}

interface ToolKind {
  id: string
  phrase: (n: number) => string
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const times = (n: number) => (n === 1 ? 'once' : `${n} times`)

/** In this order in the summary. */
const TOOL_KINDS = [
  { id: 'command', phrase: n => `ran ${plural(n, 'command', 'commands')}` },
  { id: 'read', phrase: n => `read ${plural(n, 'file', 'files')}` },
  { id: 'edit', phrase: n => `edited ${plural(n, 'file', 'files')}` },
  { id: 'write', phrase: n => `wrote ${plural(n, 'file', 'files')}` },
  { id: 'search', phrase: n => `searched ${times(n)}` },
  { id: 'list', phrase: n => `looked into ${plural(n, 'folder', 'folders')}` },
  { id: 'fetch', phrase: n => `fetched ${plural(n, 'page', 'pages')}` },
  { id: 'web', phrase: n => `searched the web ${times(n)}` },
  { id: 'world', phrase: n => `used ${plural(n, 'world tool', 'world tools')}` },
  { id: 'picture', phrase: n => `made ${plural(n, 'picture', 'pictures')}` },
  { id: 'helper', phrase: n => `sent or steered ${plural(n, 'helper', 'helpers')}` },
  { id: 'check', phrase: n => `checked on running work ${times(n)}` },
  { id: 'plan', phrase: n => `updated its plan ${times(n)}` },
  { id: 'review', phrase: n => `had ${plural(n, 'safety check', 'safety checks')}` },
] as const satisfies readonly ToolKind[]

export type ToolKindId = (typeof TOOL_KINDS)[number]['id']

/** The tools' own names, lower case, in every app. */
const BY_NAME = new Map<string, ToolKindId>(Object.entries({
  command: 'bash powershell killshell killbash shell terminal execute exec_command run_command run_terminal_cmd run_shell_command execute_code',
  read: 'read notebookread read_file view_file',
  edit: 'edit multiedit notebookedit edit_file replace_file_content multi_replace_file_content str_replace search_replace apply_patch patch',
  write: 'write write_file write_to_file create_file',
  search: 'grep glob toolsearch grep_search search_files find_by_name codebase_search tool_search search_tool',
  list: 'ls list_dir list_directory',
  fetch: 'webfetch web_fetch read_url_content web_extract',
  web: 'websearch web_search search_web',
  picture: 'generate_image image_generate',
  helper: 'agent task invoke_subagent manage_subagents delegate_task',
  check: 'bashoutput monitor wait process manage_task command_status get_command_or_subagent_output kill_command_or_subagent write_stdin',
  plan: 'todowrite update_plan update_steps todo',
} satisfies Partial<Record<ToolKindId, string>>).flatMap(([id, names]) => names.split(' ').map(name => [name, id as ToolKindId] as const)))

/** How a title begins, where an app gives a title in place of a name. */
const BY_TITLE: ReadonlyArray<readonly [RegExp, ToolKindId]> = [
  [/^editing files?\b/i, 'edit'],
  [/^guardian review\b/i, 'review'],
  [/^image generation\b/i, 'picture'],
  [/^updating plan\b/i, 'plan'],
  [/^search tools\b/i, 'search'],
  [/^list \S/i, 'list'],
]

const says = (value: unknown): value is string => typeof value === 'string' && value !== ''

export function toolKindOf({ name, input = {} }: ToolCall): ToolKindId | null {
  // Antigravity puts "Run " before the name of a tool that is no command ("Run manage_task").
  const own = name.replace(/^Run (?=[a-z]\w*_\w+$)/, '')
  const known = BY_NAME.get(own.toLowerCase())
  if (known) return known
  // An MCP tool: mcp__oasis__x (Claude, and as the engine names it), mcp_oasis_x and "MCP Tool x" (Antigravity), oasis__x (Grok).
  const server = [input.ServerName, input.server].find(says)
  if (server ? /^oasis\b/i.test(server) : /^(?:mcp__?)?oasis(?:-world)?_/i.test(own)) return 'world'
  if (server || /^mcp[_. ]/i.test(own)) return null
  if ([input.CommandLine, input.command, input.cmd].some(says)) return 'command'
  // Grok titles a look at a running command with that command's line.
  if (Array.isArray(input.task_ids)) return 'check'
  return BY_TITLE.find(([begins]) => begins.test(own))?.[1] ?? null
}

/** "Ran 12 commands, read 8 files, used 1 other tool". */
export function summarizeCalls(calls: readonly ToolCall[]): string {
  const counts = new Map<ToolKindId | null, number>()
  for (const call of calls) {
    const kind = toolKindOf(call)
    counts.set(kind, (counts.get(kind) || 0) + 1)
  }
  const parts = TOOL_KINDS.filter(kind => counts.has(kind.id)).map(kind => kind.phrase(counts.get(kind.id) || 0))
  const other = counts.get(null) || 0
  if (other) parts.push(parts.length ? `used ${plural(other, 'other tool', 'other tools')}` : `used ${plural(other, 'tool', 'tools')}`)
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
