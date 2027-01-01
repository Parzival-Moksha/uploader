// The hand-over of a move, put together (index.js changeRuntime; scripts/move-quiz.mjs measures the same code on a frozen
// thread): which rows of the thread go along (thread-brief.js), the summary of the rest (move-summary.js) and the note
// around them (runtime-note.js). Tested: src/lib/__tests__/agent-engine-move-brief.test.ts.
import { chooseThread, hisWholeFrom, renderThread, talkOf, tokensOf, withDroppedJobs } from './thread-brief.js';
import { HIS_MAX_OUT_CHARS, SUMMARY_MAX_OUT_CHARS, summarizeOlder } from './move-summary.js';
import { condenseBrief, moveNote, namedRefs } from './runtime-note.js';

/** Its text without the words a cut went through: half a hash is no hash (Hacker 2047). */
function wholeWords(e) {
  if (!e.cut) return e.text;
  const parts = e.text.replace(/\s+/g, ' ').split(/ \(… \d+ characters left out …\) /);
  return parts.map((p, i) => {
    const from = i ? p.indexOf(' ') : 0;
    const to = i < parts.length - 1 ? p.lastIndexOf(' ') : p.length;
    return from >= 0 && to > from ? p.slice(from, to) : '';
  }).join(' … ');
}

/**
 * entries: the thread, oldest first, secrets already out. complete: its first message is among them. budget: the tokens the
 * thread may take (briefTokens); day: what his last day may take on top (dayTokens). summary: what summarizeOlder takes (login, local, file ...), or null for none. facts: the
 * other fields of moveNote. earlier: the brief of the move before, used only when the thread is not all there.
 * -> { noteFor(toModel, files) -> { note, brief, tokens }, late, stats }
 */
export async function buildMoveBrief({ entries: read, complete = true, budget, day = 0, summary: how = null, facts, earlier = null, clean = (t) => t }) {
  const entries = withDroppedJobs(read);
  const { kept, older, whole, recentFrom } = chooseThread(entries, budget, clean, day);
  // The summaries together are a quarter as long as the thread part at most (a small context has no room for more), half of it his.
  const room = Math.floor(budget * 0.6);
  const maxHis = older.some((e) => e.owner) ? Math.max(1000, Math.min(HIS_MAX_OUT_CHARS, Math.floor(room / 2))) : 0;
  const summary = how ? await summarizeOlder(older, { complete, clean, excerpt: true, thread: entries, maxHis, maxOut: Math.max(1500, Math.min(SUMMARY_MAX_OUT_CHARS, room - maxHis)), ...how }).catch(() => null) : null;
  const line = (e, n) => `${e.who}: ${e.text.replace(/[\s\u0085]+/g, ' ').slice(0, n)}`;
  const asks = (rows, n) => rows.filter((e) => e.owner).slice(-n).map((e) => line(e, 400));
  const newest = kept.slice(recentFrom);
  // One message can be too long for the newest part, which is then empty: the last ones before it stand in (Merge Goat 5585).
  const last = talkOf(kept).slice(-Math.max(12, talkOf(newest).length));
  const all = {
    ...facts, dropped: Boolean(entries.findLast((e) => !e.tool && e.who !== 'you')?.dropped), summary: summary?.text || null, summaryBy: summary?.by || null, coverage: summary?.coverage || null, his: summary?.his || null,
    earlier: complete ? null : earlier,
    refs: namedRefs(last.filter((e) => e.who === 'you').map((e) => `you: ${wholeWords(e)}`)),
  };
  const thread = kept.length ? { text: renderThread(newest), before: renderThread(kept.slice(0, recentFrom)), all: complete && whole, hisFrom: complete && whole ? null : hisWholeFrom(entries, kept) } : null;
  const cut = talkOf(kept).filter((e) => e.cut).length;
  return {
    noteFor(toModel, files) {
      // Well formed: a cut through an emoji leaves half of one, and an app written in Python refuses such a text whole (Hacker 2035).
      const note = clean(moveNote({ ...all, toModel, files, thread })).toWellFormed();
      return {
        note,
        tokens: tokensOf(note),
        // What the move after this one falls back on when these files are gone or too long: the same without the thread itself.
        brief: clean(condenseBrief(moveNote({ ...all, saidIn: [], toModel, asks: asks(entries, 10), messages: last.slice(-12).map((e) => line(e, 300)) }))).slice(0, 9000).toWellFormed(),
      };
    },
    late: summary?.late || null, // asked again once a Claude account has room (late-summary.js)
    stats: { messages: talkOf(kept).length - cut, cut, owner: kept.filter((e) => e.owner).length, older: talkOf(older).length, by: summary?.by || null, his: summary?.his?.by || null },
  };
}
