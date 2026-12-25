/** What a visitor by link reads: a question on the joining screen, or why the visit is over. One reason, one sentence. */

/** What a visitor still has to say or wait for before the door opens. */
export type VisitQuestion = 'password' | 'wrong' | 'slow' | 'full' | 'crowd' | 'blocked' | 'again'

/** "in 12 minutes", rounded up; in a minute when nobody said how long. */
export function waitWords(seconds?: number | null): string {
  if (!seconds || seconds <= 60) return 'in a minute'
  const minutes = Math.ceil(seconds / 60)
  return minutes < 90 ? `in ${minutes} minutes` : `in ${Math.ceil(minutes / 60)} hours`
}

export function visitQuestionLine(question: VisitQuestion, waitSec?: number | null): string {
  switch (question) {
    case 'password': return 'This world has a password. Type it here.'
    case 'wrong': return 'That is not the password. Try again, or ask the owner for it.'
    case 'slow': return `Too many tries from your connection. Try again ${waitWords(waitSec)}.`
    case 'full': return 'This world is full right now. Try again in a minute.'
    case 'crowd': return 'This world takes only a few visitors from one connection, and yours has them already. Try again when one of them has left.'
    case 'blocked': return `Somebody on your connection was removed from this world. Visitors from there can come in again ${waitWords(waitSec)}.`
    case 'again': return 'The door closed while you came in. Try again.'
  }
}

/** One link for everybody: in an installed Oasis it opens the same world, with the person's own body. */
export const OWN_OASIS_LINE = 'Have your own Oasis? Paste the same link there under World, Online Worlds, Join.'

const LINK_AGAIN = 'Open the link you were sent again.'
/** The door stays shut for good, or the visit is over. */
export const VISIT_LINES: Readonly<Record<string, string>> = {
  'no-key': 'This browser can’t join yet. A current Chrome, Edge, Firefox or Safari (17 or newer) can: open the link there.',
  off: 'Visiting by link is switched off right now.',
  denied: 'This link or code does not open a world. Check it, or ask for a new one.',
  gone: `This visit is over. ${LINK_AGAIN}`,
  kicked: 'The owner removed you from this world.',
  removed: 'The owner removed you from this world.',
  elsewhere: 'You are in this world in another tab now.',
  'signed-out': 'You left this world.',
  replaced: `Too many visits are open from your browser or connection, so this one ended. ${LINK_AGAIN}`,
  doors: 'The owner changed who may come in, so this visit ended. Ask them for a new link.',
  room: 'Everybody left, and this invite ended with them. Ask the owner for a new link.',
  deleted: 'The owner deleted this world.',
}
