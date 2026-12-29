// The main menu's "Invite a friend" lines: one place for the desktop menu (GameMenu.tsx) and the VR menu
// (src/lib/vr/vr-menu-draw.ts), which can't import the desktop menu's module.

/** A visitor can copy just this instruction for their own coding agent, on the screen or in VR. */
export const FULL_OASIS_AGENT_SENTENCE = 'install the Oasis from github.com/Parzival-Moksha/uploader'
export const OWN_OASIS_TEXT = 'In your own Oasis, your AI agents have bodies. Walk up to one and talk to it. To install the free app on your computer, paste this line into Claude Code or Codex.'

/** The VR menu's paragraph. */
export const INVITE_TEXT = [
  'The Oasis is a 3D world on your own computer where your Claude Code agents live: each has a body, you walk up to one, tell it by voice what you need, and watch it work.',
  'To get in, tell your Claude Code: "install the Oasis from github.com/Parzival-Moksha/uploader and open it". It takes about five minutes.',
].join('\n\n')

/** The two things the desktop and phone menus copy in one tap (the owner's playtest, 14 Dec): a line to paste to a friend's agent, and the address. */
export const INVITE_AGENT_LINE = 'Tell your agent: "Install the Oasis from github.com/Parzival-Moksha/uploader and open it."'
export const INVITE_LINK = '04515.xyz'
