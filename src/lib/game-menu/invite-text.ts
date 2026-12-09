// The main menu's "Invite a friend" paragraph: one place for the desktop menu (GameMenu.tsx) and the VR menu
// (src/lib/vr/vr-menu-draw.ts), which can't import the desktop menu's module.
export const INVITE_TEXT = [
  'The Oasis is a 3D world on your own computer where your Claude Code agents live: each has a body, you walk up to one, tell it by voice what you need, and watch it work.',
  'To get in, tell your Claude Code: "install the Oasis from github.com/Parzival-Moksha/uploader and open it". It takes about five minutes.',
].join('\n\n')
