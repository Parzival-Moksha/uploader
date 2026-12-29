# Permissions: the Oasis trusts your agents

Agents in the Oasis are Claude Code (or Codex, Hermes…) sessions running on your computer, as your user. The Oasis is
built to let them work: it is not another layer of guardrails.

## As it comes (Strict permissions off)

- An agent in **default mode** asks before it runs a command or changes a file you haven't allowed. The question shows
  up as a card in the Oasis (and on Telegram, if you've connected it). One click answers it: **Allow**, **Always
  allow** or **Deny**.
- You can switch an agent to **accept edits** or **bypass** in one click, and give it a list of commands it may
  always run.
- An agent in **bypass** asks nothing. It can run any command as you and read and change any of your files, the
  Oasis's own included.

Plainly: with Strict off, another program or agent on your computer can also answer a card for you, give an agent
always-allowed commands, switch an agent to bypass, start a new agent that asks nothing, or move an agent to an app
where it asks nothing. That is the trust the Oasis runs on. Not every app can ask: Pi never does, OpenCode only if its
own settings say so, Grok follows its own settings, and an agent on Gemini asks nothing unless you pick a mode.

## If you want it otherwise: Strict permissions

**Settings › Agents › Strict permissions** (off by default). Switched on:

- "Always allow" (on a card or as a command list), switching an agent to a wider mode (accept edits, auto or bypass)
  and switching Claude in Chrome on take effect only
  after your yes where no agent can reach: a message on your Telegram naming the agent and the exact commands, with a
  code to reply (`YES <code>`, ten minutes, once), or, without Telegram, a Yes/No window the Oasis opens itself
  (Windows and macOS; Linux with `zenity` or `kdialog`, else the change is refused). "Always allow" on a card still
  lets that one call run at once.
- The same yes is needed when another agent or program starts an agent with more freedom than a plain new one has: a
  wider mode, Claude in Chrome, or something of which the Oasis cannot tell whether it asks (a program of its own,
  another machine). Nothing is changed before your yes. A move to another app never gives an agent more freedom
  than it had. Where the new app cannot ask, the move is refused unless you pick that yourself. Agents that already
  run keep the mode they have when you switch Strict on.
- A card can't be answered with an agent's own key or over the engine's plain web address.
- Every "Always allow", every switch up, also by a move, and every agent started with more freedom than a plain new one
  is told to you, your own presses too (Telegram, or a line in the Oasis page until you click **Seen**).
- Removing permissions never needs you. Switching Strict off again asks for your yes, unless someone edits its
  settings file directly, which any program running as you can do.

What Strict can't do: an agent already in bypass can do what you can, including clicking a window on your screen or
switching Strict off by editing the Oasis's settings file directly, without your yes. Nothing running as your user can
be fully walled off from another program running as your user.

## Locked agents

A few agents carry the word **locked** in their settings (the builders who run your video pipelines, for example).
Their mode, their Chrome switch and their allowed commands change only from your own Oasis page; an agent or script
asking for it is refused with a plain line, and the refusal is written in the engine's log. What a lock is, honestly:
it keeps the agents and scripts of the village from changing a locked agent by mistake or because something told them
to; it does not stop hostile software running as you on this computer. **Unlock** in its settings takes the word away.
Every change of an agent's mode or Chrome switch is written in the engine's log, with who asked.
