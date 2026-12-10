// An option a script does not know is an error, never ignored (9 Dec, Moonshots EP320: the watcher still called wake.mjs
// with --build after it had become --build-agent; ignored, it made a plain wake with the build's order in it, answered
// 'taken', and nobody built). Each script takes its own options out of its arguments and asks here about the rest. Pure.

const OPTION = /^--?[A-Za-z][\w-]*(=.*)?$/s;

/**
 * What is left over: an option nobody took, or (names given) more names than the call takes. -> that argument, or null.
 * Free text in one quoted argument is not an option ("--as is needed" has spaces); a lone word like --build is.
 * @param {string[]} rest the arguments after the script's own options were taken out
 * @param {number} [names] how many names the call takes; leave it out when the rest is free text
 */
export function leftover(rest, names = Infinity) {
  return rest.find((a) => OPTION.test(a)) ?? (rest.length > names ? rest[names] : null);
}

/** The line for it: which one, and (renamed: { '--old': 'words' }) what it is called now. */
export function leftoverLine(script, extra, renamed = {}) {
  const now = Object.hasOwn(renamed, extra) ? `: ${renamed[extra]}` : '';
  return `${script} does not know "${extra}"${now}; nothing was done`;
}
