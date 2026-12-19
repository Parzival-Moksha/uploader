"""Probe: can Mazed Percept join a room on the configured LiveKit server? Reads its keys from the Oasis .env.local / .env."""
import asyncio, os
from dotenv import dotenv_values
from livekit import rtc, api
from livekit.plugins import mazed

# Only the keys this probe needs (the Mazed key and the LiveKit project), never the whole file, as agent.py
# (Goat's read of the PR #11 port).
_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
for _file in ('.env.local', '.env'):
    for _name, _value in dotenv_values(os.path.join(_ROOT, _file)).items():
        if _name in ('MAZED_API_KEY', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET') and _value and not os.environ.get(_name):
            os.environ[_name] = _value

async def main():
    url, key, secret = os.environ['LIVEKIT_URL'], os.environ['LIVEKIT_API_KEY'], os.environ['LIVEKIT_API_SECRET']
    room_name = 'oasis-probe'
    tok = api.AccessToken(key, secret).with_identity('probe-host').with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt()
    room = rtc.Room()
    await room.connect(url, tok)
    print('host connected to', url)
    s = mazed.PerceptSession(instructions='Say hello.', voice='derek', greet=False)
    try:
        await s.start(room)
        print('PERCEPT READY, session', s.session_id)
    except Exception as e:
        print('PERCEPT FAILED:', type(e).__name__, e)
    await s.aclose(); await room.disconnect()
asyncio.run(main())
