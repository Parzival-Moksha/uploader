// Codex's tool calls (and Grok's, Gemini's) as the Oasis shows Claude's (Anorak, 28 Nov 12:08; the owner: "the way his
// tool calls are displayed is kind of weird"). Over ACP a Codex command arrives with its whole command line as the
// title (`Get-Content -LiteralPath x | Select-Object -First 40`); the page's cards know Claude's tools by name. So
// each call becomes the Claude tool it is: Read, Write, Edit, Grep, WebSearch, WebFetch, or Shell with a short title
// (the verb and its target) and the full command folded inside. Its subagents ("Start subagent <name>" / "Complete
// subagent <name>", one agentThreadId) become the helper bodies Claude's Agent calls make.
import { clip, summarizeTool } from './normalize.js';

// A command Codex wraps in PowerShell for a permission question: `"C:\...\powershell.exe" -Command '<script>'`.
const WRAPPED = /^\s*"?[^"]*?(?:powershell|pwsh)(?:\.exe)?"?\s+(?:-NoProfile\s+|-NonInteractive\s+|-ExecutionPolicy\s+\S+\s+)*-Command\s+(['"])([\s\S]*)\1\s*$/i;

/** The script itself, without a PowerShell wrapper. */
export function innerCommand(cmd) {
  const s = Array.isArray(cmd) ? cmd.join(' ') : String(cmd ?? '');
  const m = WRAPPED.exec(s);
  return (m ? (m[1] === "'" ? m[2].replace(/''/g, "'") : m[2]) : s).trim();
}

const words = (s) => (s.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((w) => w.replace(/^(["'])([\s\S]*)\1$/, '$2'));
// flags that take a value, by command family
const VALUE_FLAGS = new Set(['-path', '-literalpath', '-encoding', '-tail', '-totalcount', '-first', '-last', '-delimiter', '-value', '-pattern', '-include', '-exclude', '-filter', '-g', '--glob', '-c', '-a', '-b', '-m', '-t', '--type', '-e', '--max-count', '-context', '--context', '-itemtype', '-name']);

/** The arguments that are not flags (and not a flag's value). */
function positionals(ws) {
  const out = [];
  for (let i = 1; i < ws.length; i++) {
    const w = ws[i];
    if (/^-{1,2}[a-z]/i.test(w)) { if (VALUE_FLAGS.has(w.toLowerCase()) && i + 1 < ws.length) i++; continue; }
    out.push(w);
  }
  return out;
}
const flagValue = (ws, names) => { for (let i = 1; i < ws.length - 1; i++) if (names.includes(ws[i].toLowerCase())) return ws[i + 1]; return null; };
const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/');

/** A shell command as the Claude tool it is, else Shell with a short title. */
export function commandTool(command, cwd) {
  const full = innerCommand(command);
  const first = full.split(/\s*(?:\||;|&&|\r?\n)\s*/)[0] || full;
  const ws = words(first);
  const verb = (ws[0] || '').toLowerCase().replace(/\.exe$/, '');
  const pos = positionals(ws);
  const extra = { command: full, ...(cwd ? { cwd } : {}) };
  if (['get-content', 'gc', 'cat', 'type'].includes(verb)) {
    const file = flagValue(ws, ['-literalpath', '-path']) || pos[0];
    if (file) return { name: 'Read', input: { file_path: file, ...extra } };
  }
  if (['set-content', 'add-content', 'out-file', 'sc', 'ac'].includes(verb)) {
    const file = flagValue(ws, ['-literalpath', '-path', '-filepath']) || pos[0];
    if (file) return { name: 'Write', input: { file_path: file, ...extra } };
  }
  if (['rg', 'grep', 'findstr', 'select-string', 'sls'].includes(verb)) {
    const pattern = flagValue(ws, ['-pattern', '-e']) || pos[0] || '';
    const where = flagValue(ws, ['-path', '-literalpath']) || (flagValue(ws, ['-pattern', '-e']) ? pos[0] : pos[1]);
    return { name: 'Grep', input: { pattern, ...(where ? { path: where } : {}), ...extra } };
  }
  // Shell: the verb and its target, the whole command folded inside.
  let title = first;
  if (['get-childitem', 'gci', 'ls', 'dir'].includes(verb)) title = `list ${base(flagValue(ws, ['-literalpath', '-path']) || pos[0] || '.') || '.'}`;
  else if (['remove-item', 'rm', 'del'].includes(verb)) title = `delete ${base(flagValue(ws, ['-literalpath', '-path']) || pos[0])}`;
  else if (['copy-item', 'cp', 'move-item', 'mv'].includes(verb)) title = `${verb.startsWith('m') ? 'move' : 'copy'} ${base(pos[0])} to ${base(pos[1])}`;
  else if (['new-item', 'mkdir', 'md'].includes(verb)) title = `create ${base(flagValue(ws, ['-path', '-literalpath', '-name']) || pos[0])}`;
  else if (verb === 'git') { const rest = ws.slice(1); while (/^-[Cc]$/.test(rest[0] || '')) rest.splice(0, 2); title = ['git', ...rest.slice(0, 2)].join(' '); }
  else if (verb === 'node' || verb === 'pnpm' || verb === 'npm' || verb === 'npx') title = ws.slice(0, 3).join(' ');
  else if (verb === 'test-path') title = `check ${base(pos[0])}`;
  return { name: 'Shell', input: { description: clip(title, 80), ...extra } };
}

const SUBAGENT = /^(Start|Interact with|Interrupt|Complete) subagent (.+)$/;

/**
 * One ACP tool_call as the Oasis shows it: {name, input, summary, subagent?}. mcpName is the page's name for an MCP
 * tool (mcp__oasis__x) when the title is one.
 */
export function acpTool(u, mcpName = null) {
  const title = String(u.title || '');
  const raw = u.rawInput && typeof u.rawInput === 'object' ? u.rawInput : {};
  const sub = SUBAGENT.exec(title);
  if (sub && raw.agentThreadId) {
    const input = { description: sub[2], subagent_type: 'codex' };
    return { name: 'Agent', input, summary: `${sub[1]} subagent: ${sub[2]}`, subagent: { id: String(raw.agentThreadId), name: sub[2], action: sub[1] } };
  }
  if (title === 'wait' && raw.senderThreadId) return { name: 'Wait', input: {}, summary: 'Wait: for its subagents' };
  // Grok 1.x reaches MCP tools through two of its own (1 Dec): search_tool {query, limit} finds them, use_tool
  // {tool_name: "<server>__<tool>", tool_input} calls one. Shown as the tool itself, as Claude's and Codex's are.
  if (title === 'use_tool' && typeof raw.tool_name === 'string') {
    const m = /^(.+?)__(.+)$/.exec(raw.tool_name);
    const name = m ? `mcp__${m[1]}__${m[2]}` : raw.tool_name;
    const input = raw.tool_input && typeof raw.tool_input === 'object' ? raw.tool_input : {};
    return { name, input, summary: summarizeTool(name, input) };
  }
  // Grok's own file and shell tools, by their titles.
  const file = raw.path || raw.file_path || raw.filePath || raw.target_file;
  if (/^(read_file|view_file|read)$/i.test(title) && file) return { name: 'Read', input: { file_path: file }, summary: summarizeTool('Read', { file_path: file }) };
  if (/^(write_file|create_file|write)$/i.test(title) && file) return { name: 'Write', input: { file_path: file }, summary: summarizeTool('Write', { file_path: file }) };
  if (/^(edit_file|str_replace|search_replace|apply_patch|edit)$/i.test(title) && file) return { name: 'Edit', input: { file_path: file }, summary: summarizeTool('Edit', { file_path: file }) };
  if (/^(run_command|run_terminal_cmd|bash|shell|execute|run_shell_command)$/i.test(title) && raw.command != null) { const t = commandTool(raw.command, raw.cwd); return { ...t, summary: t.name === 'Shell' ? `Shell: ${t.input.description}` : summarizeTool(t.name, t.input) }; }
  if (title === 'search_tool' && raw.query != null) return { name: 'ToolSearch', input: { query: String(raw.query) }, summary: summarizeTool('ToolSearch', { query: String(raw.query) }) };
  if (mcpName && mcpName.startsWith('mcp__')) return { name: mcpName, input: raw, summary: summarizeTool(mcpName, raw) };
  const paths = Array.isArray(u.locations) ? u.locations.map((l) => l?.path).filter(Boolean) : [];
  const done = (name, input) => ({ name, input, summary: name === 'Shell' ? `Shell: ${input.description}` : summarizeTool(name, input) });
  if (u.kind === 'read' && paths[0]) return done('Read', { file_path: paths[0], ...(raw.command ? { command: innerCommand(raw.command) } : {}) });
  if ((u.kind === 'edit' || u.kind === 'delete' || u.kind === 'move') && paths[0]) {
    const input = { file_path: paths[0], ...(paths.length > 1 ? { files: paths } : {}) };
    const s = done(u.kind === 'edit' ? 'Edit' : 'Shell', u.kind === 'edit' ? input : { ...input, description: `${u.kind} ${base(paths[0])}` });
    if (paths.length > 1) s.summary += ` (+${paths.length - 1} more)`;
    return s;
  }
  if (/^web search$/i.test(title) || u.kind === 'fetch' && !raw.url) return done('WebSearch', { query: raw.query || raw.q || '' });
  if (u.kind === 'fetch' && raw.url) return done('WebFetch', { url: raw.url });
  if (raw.command != null) return done(...Object.values(commandTool(raw.command, raw.cwd)));
  if (u.kind === 'search') return done('Grep', { pattern: raw.pattern || raw.query || title });
  // anything else: its own title, short
  return { name: clip(title || u.kind || 'tool', 60), input: raw, summary: clip(title || u.kind || 'tool', 200) };
}
