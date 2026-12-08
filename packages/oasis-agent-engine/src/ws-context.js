// The ctx a command gets when it comes over a websocket (runCommand in index.js builds it with this; Merge Goat on
// 0ab25bd8: one builder, so a test sees exactly what his page's click produces).
// A socket is his page only with the page's Origin and no secret; one that carries an agent's or a sender's secret is
// that agent or sender, whatever Origin it sends; any other socket is an unverified local caller (Merge Goat on
// a82d764e). Known limit since 1 Dec: a local program can forge the page's Origin without a secret.

/** ws -> ctx ({ via: 'ws', browser, agentSecret, senderSecret }), or null without a socket. */
export function wsContext(ws) {
  return ws ? { via: 'ws', browser: Boolean(ws.oasisPage), agentSecret: ws.agentSecret || null, senderSecret: ws.senderSecret || null } : null;
}

/** True only for a click on his own Oasis page: a page websocket with no agent's or sender's secret; never HTTP. */
export function fromOwnersPage(ctx) {
  return Boolean(ctx && ctx.via === 'ws' && ctx.browser === true && !ctx.agentSecret && !ctx.senderSecret);
}
