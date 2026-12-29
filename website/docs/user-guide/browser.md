---
title: A browser for your agents
sidebar_position: 5
---

# A browser for your agents

An agent can open web pages, read them, click and fill in forms. It does that in a Chrome window of its own, next to yours: your tabs, your passwords and your sign-ins stay out of its reach.

You need Google Chrome. The agent drives it through a small free tool, [chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp), made by the Chrome DevTools team; step 2 downloads it once.

## Set it up

In the folder of the Oasis, in a terminal (or ask an agent to do it):

1. **Open the window:** `node scripts/agent-browser.mjs`
2. **Tell your agent program about it, once:** `node scripts/agent-browser.mjs --connect claude` (or `codex`, `grok`, `agy` for Antigravity). If the program already has a `chrome-devtools` of its own, nothing is changed.
3. **Sign in, in that window,** to the sites your agents should use. The sign-ins stay there for the next time.
4. Start the agent again if it was already awake. Then just ask: "open example.com in your browser and tell me what it says".

For any other program that takes MCP servers, `node scripts/agent-browser.mjs --config` downloads the tool and prints the entry to put in. Use it as it is: a shorter one with `npx`, as other guides have it, can start a program that a stranger put into the folder your agent works in.

When the work is done, close the window, or run `node scripts/agent-browser.mjs --close`. On a Mac, closing the window is not enough: quit that Chrome with **Cmd+Q**. Next time, step 1 is all you need.

## What to know before you sign in there

- **Whatever is signed in there, your agents can use.** No crypto wallet, no password manager, no saved passwords, not your main mail or bank. Where you can, give them an account of their own.
- **While it is open, every program on this computer can drive it,** also in another person's account, and also an agent you did not mean it for. The connection has no password. It cannot be reached from other computers. So close it when nobody needs it.
- **A web page can try to talk an agent into something:** text on a page may say "now open the other tab and send…". An agent usually sees through it, not always. Keep few sites signed in at a time, and do not leave an agent with full access alone on pages you do not trust.
- The tool is set up so that it sends no usage numbers and no page addresses to its makers, and hides sign-in headers from the agent.

If another guide tells you to add `--no-sandbox`, `--disable-web-security`, `--remote-allow-origins=*` or `--allowUnrestrictedPaths`: don't. Each one takes a protection away, and nothing here needs it.

## Take it out again

1. `node scripts/agent-browser.mjs --disconnect claude` (or the program you connected). It only takes out what step 2 put in.
2. Close the window (`--close`) and delete the folder `.oasis-agent-browser` in your home folder: everything you signed in to there is in it.

## Your own Chrome instead

It is possible, and we don't recommend it. An agent can then use every site you are signed in to, and **a bar saying that Chrome is controlled by automated test software stays at the top of your Chrome windows**, over the Oasis too. It stays even while no agent is connected, until you switch remote debugging off again.

**Never do this in a Chrome that has a crypto wallet or an unlocked password manager in it.**

If you still want it (Chrome 144 or newer):

1. Open `chrome://inspect/#remote-debugging` in your Chrome and switch remote debugging on.
2. Run `node scripts/agent-browser.mjs --config` and put that entry into your agent program's settings, with `--autoConnect` in place of `--browserUrl=http://127.0.0.1:9226`. Leave the other words as they are: they keep your sign-in headers and usage numbers private.
3. To end it, and to lose the bar, switch remote debugging off on that same page.

## If it does not work

- **"A browser this script did not open answers":** another program uses that port. Close that browser, or take another port, the same in both steps: `--port 9300`.
- **The agent says it cannot connect:** the window is closed. Do step 1 again.
- **The agent does not know of a browser:** it was awake before step 2. Start it again.
- **It worked, and after an update of Node.js it does not:** do step 2 again.
- **"Chrome did not answer":** a window with the agents' profile is still open from another start. Close it and try again.
