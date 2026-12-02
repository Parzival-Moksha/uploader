"""The pack's own check that the guide and allow.json cannot drift (Anorak 2 Dec 03:44: Tyler has NO shell; the Studio's work runs
through one engine tool, studio_run, with three fixed verbs).

Fails (exit 1, printing why) when:
- allow.json carries any shell rule ("commands"), or studio_run's verbs are not exactly setup / job / thumbs;
- the guide calls studio_run with a verb outside those three, or tells Tyler to type a command line outside its one fallback
  paragraph (for an Oasis without studio_run);
- the guide names an Oasis tool allow.json does not list;
- a file the guide writes is not under allow.json's writeUnder;
- CLAUDE.md and AGENTS.md differ, or setup.py stops writing the fallback commands into config.json.

    python check_allow.py          (plain Python 3.9+)"""
import json
import re
import sys
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
VERBS = {"setup", "job", "thumbs"}
WORLD = ("get_world_state", "query_objects", "place_media", "modify_object", "remove_object", "create_spatial_web_object",
         "set_studio_station", "studio_run")


def main():
    fails = []
    allow = json.loads((HERE / "allow.json").read_text(encoding="utf-8"))
    guide = (HERE / "CLAUDE.md").read_text(encoding="utf-8")
    if guide != (HERE / "AGENTS.md").read_text(encoding="utf-8"):
        fails.append("CLAUDE.md and AGENTS.md differ (Codex reads AGENTS.md)")
    if 'cfg["commands"]' not in (HERE / "setup.py").read_text(encoding="utf-8"):
        fails.append("setup.py no longer writes config.json's commands (the guide's fallback for an Oasis without studio_run)")
    if '"work" / "inbox"' not in (HERE / "setup.py").read_text(encoding="utf-8"):
        fails.append("setup.py does not create work/inbox, the only folder a summoned Tyler may write in (a fresh pack has none)")
    # allow.json: no shell, exactly three verbs
    if "commands" in allow:
        fails.append("allow.json has 'commands': Tyler gets no shell rule of any kind")
    run = allow.get("studio_run") or {}
    verbs = {k for k in run if not k.startswith("_") and k != "id"}
    if verbs != VERBS:
        fails.append(f"studio_run's verbs are {sorted(verbs)}, not exactly {sorted(VERBS)}")
    for v in ("job", "thumbs"):
        args = run.get(v, [])
        if args[1:3] != ["-I", "studio_job.py"]:
            fails.append(f"studio_run {v} does not run studio_job.py with -I: {args}")
    names = {t if isinstance(t, str) else t["tool"] for t in allow.get("oasis_tools", [])}
    if "studio_run" not in names:
        fails.append("allow.json's tools do not include studio_run")
    # the guide: every studio_run call uses one of the three verbs
    called = set(re.findall(r'studio_run`? with `\{"verb": "([a-z-]+)"', guide))
    if not called:
        fails.append("the guide never calls studio_run")
    for v in called - VERBS:
        fails.append(f"the guide calls studio_run with the verb '{v}', which does not exist")
    for v in VERBS - called:
        fails.append(f"the guide never says how to call studio_run '{v}'")
    # the guide: no command lines to type, except the one fallback paragraph
    fallback = guide[guide.find("(Only an Oasis that gives you no `studio_run`"):]
    fallback = fallback[:fallback.find(")\n") + 2] if fallback else ""
    body = guide.replace(fallback, "")
    for block in re.findall(r"```\n(.*?)```", body, re.S):
        for ln in block.strip().splitlines():
            if re.search(r'^\s*"?(python3?|py|cd|pip|ffmpeg|bash|sh|powershell)\b|^\s*"?([A-Za-z]:[\\/]|/[a-z])|studio_job\.py|setup\.py|&&', ln):
                fails.append(f"the guide shows a command line to type: {ln.strip()}")
    if "Write `results/" in guide or "write `results/" in guide:
        fails.append("the guide tells Tyler to write in results/: only studio_job.py writes there")
    # the guide: world tools it names are on the list
    for tool in set(re.findall(r"`(" + "|".join(WORLD) + r")`", guide)):
        if tool not in names:
            fails.append(f"the guide names the tool {tool}, which allow.json does not list")
    # the guide: files it writes are under writeUnder
    under = [PurePosixPath(u.replace("{TY}", "/s/tyler").replace("{STUDIO}", "/s")) for u in allow.get("writeUnder", [])]
    for w in ("/s/tyler/work/inbox/studio-20261202-021752.txt", "/s/tyler/work/inbox/studio-20261202-021752.upload.txt"):
        if not any(PurePosixPath(w).is_relative_to(u) for u in under):
            fails.append(f"the guide writes {w}, which is not under writeUnder {allow.get('writeUnder')}")
    if fails:
        print("DRIFT:\n- " + "\n- ".join(fails))
        return 1
    print(f"in step: no shell rule; studio_run verbs {sorted(VERBS)} in allow.json and in the guide; {len(names)} tools; writes under writeUnder")
    return 0


if __name__ == "__main__":
    sys.exit(main())
