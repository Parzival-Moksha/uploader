// ░▒▓ PRESENCE GUARD — which page's report of looks and places may go into the agents' cards ▓▒░
// 9 Dec 03:06 (docs/incidents/2026-12-09_test-page-rewrote-cards.md): a test Next server on another port, with no
// identity file of its own, served its page an empty store; the page fell back to gallery avatars and its default
// world, and its engine client used the live engine's default address, so its `presence` rewrote 49 cards (wrong
// avatar, voice, world Portal Zero). Anorak, 9 Dec: the live engine never takes looks or world from a page whose
// identity store is empty. The engine cannot see the page's store, but it can read the true one (the page server's
// /api/village/identity, IDENTITY_URL): a page that read it reports the skins it holds; a page that read an empty or
// another store reports other skins. Pure: no fetch, no files.

const strip = (avatar) => (typeof avatar === 'string' ? avatar.replace(/[?#].*$/, '') : '');

/**
 * reports: [{ key (the card key: session), avatar }] (only the ones that name an agent with a card).
 * store: the identity file ({ agents: { <session>: { skin } } }) or null when it could not be read.
 * -> { foreign, compared, disagree, why }
 *    foreign: the report is not to be written. A page whose store is empty, or another store, sends skins that are
 *    not the true store's: more than half of those it can be compared on disagree. A single new skin (the owner just
 *    changed one, the store write not seen yet) is never enough by itself when others agree.
 *    Nothing comparable (no store, or no stored skin for any of them): not foreign, as before the guard.
 */
export function judgePresence(reports, store) {
  const agents = store && typeof store === 'object' && store.agents && typeof store.agents === 'object' ? store.agents : null;
  let compared = 0;
  let disagree = 0;
  for (const r of Array.isArray(reports) ? reports : []) {
    const skin = agents && r?.key ? strip(agents[r.key]?.skin) : '';
    const avatar = strip(r?.avatar);
    if (!skin || !avatar) continue;
    compared += 1;
    if (skin !== avatar) disagree += 1;
  }
  const foreign = compared > 0 && disagree * 2 > compared;
  return {
    foreign,
    compared,
    disagree,
    why: foreign ? `${disagree} of ${compared} avatars are not the ones in the identity store: a page reading another store (a test copy?)` : '',
  };
}
