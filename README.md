# The Oasis

![Walking up to a Claude Code session in the village at sunset and talking to it](oasis.gif)

Your own Claude Code sessions, and the Codex or Claude Code agents you summon, as characters in a 3D village at sunset, on your own machine. Walk up to any of them and talk, by typing or by voice. What you say in the village arrives in that same session.

**Codex users:** summon a Codex agent from the Summon circle, on your own Codex login (the first one downloads the Oasis's Codex adapter once, about 540 MB). It talks in the village and builds with the world tools. Codex sessions you run outside the Oasis don't appear as characters.

**Local models:** an agent can also run on a model on your own computer, with no Claude or Codex account: see [An agent on a local model](#an-agent-on-a-local-model).

**Watch it first (5 minutes):** [Claude Code, in 3D](https://youtu.be/X5pplG1zsFE)

## Install: one sentence

**Your computer needs three things first.** Already have them? Skip to the sentence.

| | Windows (PowerShell) | Mac (Terminal) |
|---|---|---|
| **Node.js 20 or later, and git** | two installers: [Node.js](https://nodejs.org/en/download) (the LTS one, .msi) and [Git](https://git-scm.com/downloads/win) (64-bit setup). Keep every default, Next to the end | `xcode-select --install` for git, then the LTS installer from [nodejs.org](https://nodejs.org) |
| **Claude Code** (or Codex) | the one line just below this table | `curl -fsSL https://claude.ai/install.sh \| bash` |
| **Signed in** | that same line starts the sign-in | run `claude` once and sign in when it asks |

**Claude Code on Windows, one paste in PowerShell.** It installs Claude Code with Anthropic's own installer, lets Windows find `claude` in new terminals (it adds the folder `$env:USERPROFILE\.local\bin` to your user PATH, once), and starts the sign-in: sign in when it asks.

```powershell
irm https://claude.ai/install.ps1 | iex; $b = "$env:USERPROFILE\.local\bin"; $u = [Environment]::GetEnvironmentVariable('Path', 'User'); if (-not (("$u" -split ';') -contains $b)) { [Environment]::SetEnvironmentVariable('Path', ((@("$u" -split ';' | Where-Object { $_ }) + $b) -join ';'), 'User') }; $env:Path += ";$b"; & "$b\claude.exe"
```

Open PowerShell (Windows) or a terminal (Mac) to paste each line. Close it and open a new one after installing, so it finds the new commands. Windows asks "Do you want to allow this app to make changes?" while it installs Node and git: answer Yes.

**Already use winget?** One line does both: `winget install -e --id OpenJS.NodeJS.LTS --source winget; winget install -e --id Git.Git --source winget`. Without `--source winget` it can first ask you to accept the Microsoft Store's terms. If it fails (it did on an older Windows 10 laptop we tried), take the two installers.

**The Claude app alone is not enough:** it doesn't give your computer the `claude` command the Oasis needs. Install Claude Code with the line above, then run it once and sign in when it asks (on Windows the one-paste line above does both).

Then tell your coding agent (Claude Code, Codex, or any agent that can run commands):

```
install the Oasis from github.com/Parzival-Moksha/uploader and open it
```

**Install takes about 5 to 10 minutes · download 600 MB · 3.5 GB on disk (have 6 GB free if Node, git and Claude Code are still to come) · about 1 to 2.5 GB more the first time you make a video.**

**No coding agent at all?** Install Node.js and git (first row), then run the two lines under "By hand" below in a terminal. The village opens, and you can walk and build. To summon an agent, install Claude Code or Codex and sign in, as above, or use [a local model](#an-agent-on-a-local-model).

That is all: no plugin, no slash command. It clones this repository (**about 600 MB**: every world and avatar), installs and builds it and opens the village in your browser: about 5 minutes in all on our Windows test machine and on a clean Mac, measured on 24 Nov (more on a slow line; the download alone took half a minute on a fast one). Every Claude Code session on this machine shows up there. It runs on Windows, macOS and Linux.

By hand, the same thing, in any terminal (Windows PowerShell too):

```
git clone --depth 1 https://github.com/Parzival-Moksha/uploader.git
node uploader/scripts/oasis.mjs start
```

The first start takes about 5 minutes; then the village opens in your browser by itself. Leave this window open.

Start it only this way (`pnpm dev` and `npm start` run the same script): `next dev` or `next start` alone gives a page without the engine, the database or the village, an empty world where nobody can be summoned. `node scripts/oasis.mjs status` says what is running and which version, `node scripts/oasis.mjs stop` stops it. **To update:** in the Oasis folder, `node scripts/oasis.mjs update` (git pull, then a rebuild; your worlds, agents and keys stay). The version is in the main menu (M), under the Oasis's name. It works the same on Windows, macOS and Linux. (macOS: installs and opens on a clean Mac at every release, checked by machine; no person has watched a Mac install yet. Linux: written with care, not yet run by us.)

## An agent on a local model

An agent in the village can think with a model that runs on your own computer, through [Ollama](https://ollama.com). It gets the same world tools as any other agent; how well it uses them depends on the model. With a model Ollama runs on your computer (not one of its cloud models), what it reads stays on your machine.

1. **Get a model that can use tools, as large as your card can hold.** Two agents in our own village run on Qwen4-35B-A3B in its 2-bit version, served with llama.cpp from a laptop with a 16 GB RTX 3080. They fix code and place things in the world. A 9B model on an 8 GB card with other programs open was too slow to be useful.
2. **Give it room: a context length of at least 64,000.** On a graphics card with less than 24 GB, Ollama starts with about 4,000, which is too little for an agent. Change it in the Ollama app under Settings (the context length slider), or set `OLLAMA_CONTEXT_LENGTH=64000` before Ollama starts. A longer context takes more memory. `ollama ps` shows the length in use, and whether the model fits your graphics card.
3. **In the Oasis:** Agents → **Summon an agent** → **Any model**. The address is already Ollama's. Press **List its models**, pick yours, and press **Summon**.

**Give it a folder of its own.** It runs commands and changes files without asking first (only Oasis tools that spend money, or make, clear or switch a world, ask), and small models make odd moves.

The first one downloads a small open-source agent program once ([Pi](https://github.com/earendil-works/pi), about 27 MB, plus its own Node.js if yours is older than 22.19), so that first summon needs the internet. A model that does not fit your graphics card still runs, but slowly.

The same form has buttons for LM Studio and OpenRouter, and takes any other address that speaks the OpenAI or Anthropic style, with a key if it needs one. We have not tested those two from a fresh install yet. With an address on the internet, what the agent reads goes there; the form says so under the address.

## Optional: the Claude Code plugin

Not needed for anything above. It is for people who live in Claude Code and want, from any session, `/oasis`: it opens the village with that session in front of you, gives that session the world tools (look at the world, build in it), and lets you talk from the village to sessions running in the Claude Code app or a terminal. It installs the same full Oasis as this repository, from the release.

```
/plugin marketplace add Parzival-Moksha/uploader
/plugin install oasis@oasis
```

Then type `/oasis` in a new session (the first time it downloads the release and builds it, a few minutes). To update an Oasis the plugin installed: `/oasis update` (plain `/oasis` never updates; it says when a newer one is ready).

## What runs on your machine

- **The page server** on `127.0.0.1:4516` (Next.js): the 3D village in your browser.
- **The agent engine** on `127.0.0.1:4530`: it lists your Claude Code sessions from `~/.claude/projects`, mirrors them, and runs the ones you start in the village as ordinary `claude` processes under your own account, with the permission mode you choose. Permission prompts appear in the village for you to answer; nothing is approved for you.
- **Voice typing sets itself up in the background** on first start without an ElevenLabs key. If needed, it downloads a checked private copy of Python for Windows x64, Apple silicon or Linux x64/arm64. It downloads about 50 MB of packages from PyPI and a 259 MB English model (Moonshine) from download.moonshine.ai. Once ready, it transcribes locally. While it loads or on unsupported machines (Intel Macs and macOS before 15), browser dictation can send audio to the browser maker. Set `OASIS_EARS_INSTALL=0` in `.env` to disable setup.
- **Conversation** beside an agent’s voice button lets you record or choose audio and review who said what. Choose the count if you know it. You can rename speakers, merge a split speaker or change a turn before adding the text to your draft. Over 2,000 words, the draft gets a local Markdown attachment instead. The [speaker models](packages/oasis-agent-engine/ears/CONVERSATION.md) download on first use (about 32 MB). For more languages choose Parakeet v3 (about 490 MB).
- **Only when you host a party (no longer in the menu; for now an experiment: set `oasis-party-host` to `1` in the page's local storage):** a party server on this computer's address in your Wi-Fi, port 4680, and an answer to "who has a party?" on UDP port 4599, until you stop the party. Anyone on the same network can join, without a password. They get a separate copy of one world, run from its own folder (`~/.oasis/party`): no agents, none of your worlds, uploads or generated files, and none of your keys unless you switch paid spells on for the evening (then the four spell keys, with a budget). They do see the models in your catalog, to build with. The first time, Windows may ask whether Node.js may use the network.
- **Off unless you switch it on:** the old Codex panel, whose routes run `codex exec` without approvals or sandbox. Put `OASIS_CODEX_PANEL=1` in the Oasis's `.env` and start it again if you want it. Codex agents in the village don't need it.
- Both servers listen on this machine only; only a party you host can be reached from your network. Nothing is sent to us: no account, no telemetry.

## Once it runs

- **Summon a guide** (Agents, top left) starts a first agent that greets you and shows the keys.
- **/docs** in the Oasis (for example `http://localhost:4516/docs`): your first minutes, the keys, agents, building, voice, and what to do when something is wrong.
- A coding agent should read [AGENTS.md](./AGENTS.md): install, start, open, summon, build, report a problem, in one page.

## Voice

- Agents can speak. By default they use your browser's built-in voices: free, no key.
- You can talk instead of typing (T next to an agent): on this machine with the local helper above, or with your browser's speech recognition until it is ready.
- **Voice messages** use the local helper once it’s ready if you have no ElevenLabs key. With a key, recordings go to ElevenLabs for transcription by default. You can choose either service under **Settings → Sound → Voice messages**.
- Optional: an ElevenLabs voice with your own key (`ELEVENLABS_API_KEY` in `.env`). Then the text to be spoken goes to ElevenLabs under your account.

## VR (Meta Quest)

- The Oasis listens on this computer only (127.0.0.1), so a Quest's own browser cannot open it.
- Connect the Quest to this computer with Meta Quest Link (cable) or Air Link (Wi-Fi), open the Oasis in desktop Chrome, and press Enter VR.
- The headset then shows the Oasis that this computer draws; nothing is opened to your network.

## About this repository

This is the packaged Oasis: the village, the agent engine, the Claude Code plugin and a Hermes skill, with only assets that may be passed on. A script makes it from the authors' main repository; pull requests here are welcome all the same and are carried over by hand (see CONTRIBUTING.md).

## What the characters can do today

- Your own body and every agent stand, idle, walk, jog, sprint, roll, talk with moving hands, cast, flinch and fall. These come from the Quaternius Universal Animation Library (CC0).
- They do not dance, sit, wave or emote yet. The dances and some walks in the authors' own Oasis are Mixamo files, which Adobe does not allow to be passed on as files, so they are not in this package. A free set is being added.
- Agents move their mouths with both browser voices and ElevenLabs voices. For a browser voice, the Oasis estimates mouth shapes from the words and speaking speed.
- 58 avatars: 56 CC0, each saying so in its own file, and two of ours, the founder's own bodies, free to wear inside the Oasis.

## Something broke?

Open an issue at https://github.com/Parzival-Moksha/uploader/issues with what the screen said, word for word, and your system (Windows, macOS, Linux). You get an answer within a day.

## Contributing

Pull requests are welcome here: fixes for a Mac, Linux or your setup most of all. See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Licences

The code is MIT (see `LICENSE`). Pictures, 3D models, avatars, animations, sounds and fonts keep the licences of their authors. Every avatar, sound, picture, animation and font is listed with its source and licence in `ASSETS.md`.
