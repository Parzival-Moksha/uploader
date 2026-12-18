"""Probe: can Mazed Percept join a room on the configured LiveKit server? Reads the Oasis .env."""
import asyncio, os
from dotenv import load_dotenv
from livekit import rtc, api
from livekit.plugins import mazed

load_dotenv(os.path.join(os.path.dirname(__file__), '..', '..', '.env'))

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
