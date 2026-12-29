---
title: Agents
sidebar_position: 2
---

# Agents

Every agent in the village is a real Claude Code session (or a Hermes agent) on your machine. What you say to it in the village arrives in that session; what it does, it does in its folder, under your own plan.

## Summon

- Open **Agents → Summon an agent**, or choose **Spells → Agents → Claude Code** to have the agent appear in front of you. Both work without a circle.
- To place a circle, choose **Spells → Build → Object Gallery → Functional → Summoning Circle** and click the ground. Stand inside and press **E** to open the summon menu. If an agent is nearby, **E** opens that agent's panel.
- **New session:** a name, the model, the permissions (from "ask before acting" to "full access"), an avatar, an optional "who it is" line for its card, and the folder it works in (shown quietly; **change** picks another).
- **Continue session:** your existing sessions, newest first. One that is open in another window can be summoned as a copy.
- **Any model:** an agent on a model you run yourself, for example with Ollama (its address is already filled in). Press **List its models**, pick one that can use tools, and give it a context length of at least 64,000 in Ollama's settings. The first one downloads the Pi agent program once (about 27 MB).
- **Codex:** a new agent on your own Codex login. The first one downloads its adapter once (about 540 MB).
- **Hermes:** pick one of the Hermes profiles on this machine.

## Talk

- Walk up to an agent: the keys show above it. **E** its panel, **F** its full screen, **V** talk by voice. **N** jumps to the next agent that needs you.
- An agent that needs a decision shows an exclamation mark and a card in its panel: allow, deny, or answer. Nothing is approved for you.
- It can use web pages too, in a Chrome window of its own, once you have set one up: [A browser for your agents](./browser.md).
- Each reply ends with one spoken line. It is said in your browser's own voice, or with ElevenLabs if you add a key.

## Look after them

- **Settings** in an agent's panel: its name, who it is, avatar, voice, when it wakes on its own, where it lives.
- **Dismiss** (or **Delete** with the agent selected) ends its process; the session itself stays in Claude Code and can be continued later.
- If every Claude account on the machine is out of usage, the summon menu says so and until when; an agent summoned then waits and goes on by itself.
