// A /w/<id> link to a world the visitor does not own opens it in view mode, while the app quietly picks a home world.
// That background pick must not take over the address bar (the owner, 15 Dec: forms.04515.xyz landed in the lobby and
// the bar said /w/worlddemocommons). Only a switch the visitor makes rewrites the URL.
export function holdsDeepLinkUrl(opts: { keepDeepLink?: boolean; preferredWorldId?: string | null; id: string }): boolean {
  return Boolean(opts.keepDeepLink && opts.preferredWorldId && opts.preferredWorldId !== opts.id)
}
