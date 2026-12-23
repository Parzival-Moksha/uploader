// A path or file name as ONE literal argument in a command an agent or the owner pastes into PowerShell or bash.
// Double quotes wherever both shells keep the text as it is (the form the permission rules know); single quotes when
// it holds something double quotes would expand or end on: an install in "Oasis $Preview" lost "$Preview" (Merge Kid,
// 23 Dec). PowerShell also reads typographic quotes as quote marks. `shell`: 'powershell' or 'bash'. The two differ
// only for a text with such a character AND an apostrophe: PowerShell doubles it, and bash would silently drop a
// doubled one and pick another file (Hacker and Merge Kid, 23 Dec), so a note gives both (commandForms).
export function shellArg(text, shell = globalThis.process?.platform === 'win32' ? 'powershell' : 'bash') {
  const s = String(text);
  if (!/[$`"\u201c\u201d\u201e]/.test(s)) return `"${s}"`;
  return `'${shell === 'powershell' ? s.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&') : s.replace(/'/g, "'\\''")}'`;
}

/**
 * The command a note shows: `write(quote)` builds it. One entry with no label where PowerShell and bash read the same
 * line, else one for each, labelled: an agent's shell is not known when the note is written.
 */
export function commandForms(write) {
  const powershell = write((text) => shellArg(text, 'powershell'));
  const bash = write((text) => shellArg(text, 'bash'));
  return powershell === bash ? [{ label: '', line: powershell }] : [{ label: 'PowerShell: ', line: powershell }, { label: 'Bash: ', line: bash }];
}

/**
 * How a command may spell one of our scripts, for the rules that let an agent run it without a card. A plain path:
 * double-quoted and bare. A path with a $ or a backtick: a shell reads another path from those two spellings, so only
 * shellArg's single-quoted one, and only when PowerShell and bash read that same line as this very script. With an
 * apostrophe too they do not (bash would run a sibling folder's script), so there is none and the card stays (Hacker).
 */
export function scriptSpellings(script) {
  const plain = `"${script}"`;
  const literal = shellArg(script, 'powershell');
  if (literal === plain) return [plain, String(script)];
  return literal === shellArg(script, 'bash') ? [literal] : [];
}
