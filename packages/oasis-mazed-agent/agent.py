"""Oasis ⇄ Mazed Percept bridge.

A small local HTTP service. For each Oasis call the page server POSTs /start with a LiveKit room name, the
agent's instructions, voice, the Oasis world tools (OpenAI function schemas) and the player's identity.
This service joins that room, starts Percept-1 there (Mazed's cloud joins the room and talks to the player
directly: audio and captions go straight to the browser), and forwards every tool call Percept makes to the
player's browser over LiveKit RPC ("oasis.tool"), where the Oasis runs it like any other realtime tool.
The host leaves when the player leaves or Percept closes.

Run:  the page server starts it (uv sync --locked here once). By hand: set MAZED_BRIDGE_TOKEN, then
      uv run python agent.py   (reads only MAZED_API_KEY and the LIVEKIT_* lines of ../../.env and ../../.env.local)
Port: MAZED_AGENT_PORT (default 7891), bound to 127.0.0.1 only.

Every request must carry the header X-Oasis-Bridge with MAZED_BRIDGE_TOKEN. Any web page in the owner's browser
can reach 127.0.0.1, so a request with an Origin header (a browser's) is refused, and POSTs must be JSON.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re

from aiohttp import web
from dotenv import dotenv_values
from livekit import api, rtc
from livekit.agents import llm
from livekit.plugins import mazed

# Only this bridge's own keys, never the rest of the Oasis env (Hacker, 18 Dec). What the page passed wins.
OWN_KEYS = ("MAZED_API_KEY", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "MAZED_AGENT_PORT")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
for env_file in (".env.local", ".env"):
    for name, value in dotenv_values(os.path.join(ROOT, env_file)).items():
        if name in OWN_KEYS and value and not os.environ.get(name):
            os.environ[name] = value
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("oasis-mazed")

PORT = int(os.environ.get("MAZED_AGENT_PORT", "7891"))
TOOL_RPC = "oasis.tool"
MAX_RESULT = 13_000  # Percept's tool results ride a LiveKit RPC (about 14 KB)
MAX_CALLS = 2
TOKEN = os.environ.get("MAZED_BRIDGE_TOKEN", "").strip()
ROOM_NAME = re.compile(r"^oasis-call-[0-9a-f]{12}$")
PLAYER_NAME = re.compile(r"^oasis-player-[0-9a-f]{8}$")
HOST_NAME = re.compile(r"^oasis-host-[0-9a-f]{8}$")
calls: dict[str, asyncio.Task] = {}


@web.middleware
async def guard(request: web.Request, handler):
    """Only the Oasis page server: no browser (Origin), the shared token, JSON bodies."""
    if "Origin" in request.headers:
        return web.json_response({"error": "not for browsers"}, status=403)
    given = request.headers.get("X-Oasis-Bridge", "")
    if not TOKEN or not hmac.compare_digest(given.encode(), TOKEN.encode()):
        return web.json_response({"error": "unauthorized"}, status=401)
    if request.method == "POST" and request.content_type != "application/json":
        return web.json_response({"error": "JSON only"}, status=415)
    return await handler(request)


def forward_tool(room: rtc.Room, player: str, schema: dict):
    """A raw function tool that runs in the player's browser."""

    async def run(raw_arguments: dict[str, object]) -> str:
        payload = json.dumps({"name": schema["name"], "arguments": raw_arguments})
        try:
            result = await room.local_participant.perform_rpc(
                destination_identity=player, method=TOOL_RPC, payload=payload, response_timeout=50.0
            )
        except Exception as e:  # the browser hung up, timed out or the tool threw
            raise llm.ToolError(f"The Oasis could not run {schema['name']}: {e}") from e
        return result if len(result) <= MAX_RESULT else result[:MAX_RESULT] + "…(cut)"

    return llm.function_tool(
        run,
        raw_schema={
            "name": schema["name"],
            "description": schema.get("description", ""),
            "parameters": schema.get("parameters") or {"type": "object", "properties": {}},
        },
    )


async def run_call(room_name: str, body: dict, ready: asyncio.Future) -> None:
    url, key, secret = os.environ["LIVEKIT_URL"], os.environ["LIVEKIT_API_KEY"], os.environ["LIVEKIT_API_SECRET"]
    player = body["player_identity"]
    host = body["host_identity"]
    token = (
        api.AccessToken(key, secret)
        .with_identity(host)
        .with_name("Oasis")
        .with_kind("agent")
        .with_grants(api.VideoGrants(room_join=True, room=room_name, can_publish=True, can_subscribe=False))
        .to_jwt()
    )
    room = rtc.Room()
    percept: mazed.PerceptSession | None = None
    player_left = asyncio.Event()
    room.on("participant_disconnected", lambda p: p.identity == player and player_left.set())
    try:
        await room.connect(url, token)
        tools = [forward_tool(room, player, t) for t in body.get("tools") or [] if t.get("name")]
        percept = mazed.PerceptSession(
            instructions=body.get("instructions") or "You are a friendly guide in the Oasis.",
            tools=tools,
            voice=body.get("voice") or "derek",
            greet=bool(body.get("greet", True)),
            participant_identity=player,
        )
        await percept.start(room)
        log.info("call %s live (percept %s, %d tools)", room_name, percept.session_id, len(tools))
        if not ready.done():
            ready.set_result(percept.session_id)
        closed = asyncio.create_task(percept.wait_closed())
        left = asyncio.create_task(player_left.wait())
        await asyncio.wait({closed, left}, timeout=6 * 3600, return_when=asyncio.FIRST_COMPLETED)
        for t in (closed, left):
            t.cancel()
    except Exception as e:
        log.exception("call %s failed", room_name)
        if not ready.done():
            ready.set_exception(e)
    finally:
        if percept:
            try:
                await percept.aclose()
            except Exception:
                pass
        await room.disconnect()
        calls.pop(room_name, None)
        log.info("call %s ended", room_name)


async def start(request: web.Request) -> web.Response:
    body = await request.json()
    room_name, player, host = body.get("room"), body.get("player_identity"), body.get("host_identity")
    if not all(isinstance(v, str) for v in (room_name, player, host)) or not (
        ROOM_NAME.match(room_name) and PLAYER_NAME.match(player) and HOST_NAME.match(host)
    ):
        return web.json_response({"error": "room, player_identity and host_identity are required"}, status=400)
    if room_name in calls:
        return web.json_response({"error": "that room already has a call"}, status=409)
    if len(calls) >= MAX_CALLS:
        return web.json_response({"error": f"at most {MAX_CALLS} Mazed calls at once"}, status=429)
    ready: asyncio.Future = asyncio.get_running_loop().create_future()
    calls[room_name] = asyncio.create_task(run_call(room_name, body, ready))
    try:
        session_id = await asyncio.wait_for(ready, 45)
    except Exception as e:
        return web.json_response({"error": f"Percept did not start: {e}"}, status=502)
    return web.json_response({"ok": True, "session_id": session_id})


async def stop(request: web.Request) -> web.Response:
    body = await request.json()
    room_name = body.get("room") if isinstance(body.get("room"), str) else ""
    task = calls.pop(room_name, None)
    if task:
        task.cancel()
    return web.json_response({"ok": True, "stopped": bool(task)})


async def health(_: web.Request) -> web.Response:
    missing = [n for n in ("MAZED_API_KEY", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET") if not os.environ.get(n)]
    return web.json_response({"ok": not missing, "missing": missing, "calls": len(calls)})


def main() -> None:
    if not TOKEN:
        raise SystemExit("MAZED_BRIDGE_TOKEN is not set: the Oasis page server starts this bridge with one.")
    app = web.Application(middlewares=[guard])
    app.add_routes([web.post("/start", start), web.post("/stop", stop), web.get("/health", health)])
    log.info("Oasis Mazed bridge on http://127.0.0.1:%d", PORT)
    web.run_app(app, host="127.0.0.1", port=PORT, print=None)


if __name__ == "__main__":
    main()
