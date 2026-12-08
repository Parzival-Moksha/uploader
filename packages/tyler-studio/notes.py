"""PROMPT INSIDE THE VIDEO (the owner, 5 Dec, in his own Studio take: "make it on/auto/off, on by default"): the instructions a person
SPEAKS into a recording, found in its words, each with its time, and cut from the film.

  EDITOR    "note to the editor ...", "Tyler, ... listen", "delete that", "cut this", "don't include this", "make this the title",
            "I want five thumbnails": an instruction for the video. Cut from the film; listed for the agent, who acts on it.
  DEBUGGER  "note to the debugger", "it's a bug", "doesn't work", "should be ..." about the app: a bug report. Cut from the film; listed.

Each note spans its sentence (at most MAX_SENT s). Only an ADDRESSED note is cut (see ADDRESS); every other match, and any 'keep this'
ask, is listed as a possible note and stays in the film (precision over recall: when unsure, keep). Pure: words in, notes out; the job does the cutting. Started from cb_video's tools/editor_notes.py (Tyler)."""
import re

EDITOR = re.compile(r"\b(note to (the |my )?editor|dear editor|editor,|to the editor|tyler,? (if you'?re |if you are |are you )?listen|"
                    r"delete (that|this|it)|cut (that|this|it)( out)?|don'?t include (this|that)|(that|this) (last )?(sentence|part|bit) "
                    r"(is )?(to be )?deleted|make this the title|(i|we) want (all )?(five|5|\w+) (different )?thumbnails|slow (it )?down|"
                    r"rewind|focus on (his|my) face|let'?s (re-?record|redo)|to be deleted)\b", re.I)
KEEP = re.compile(r"\b(should be (absolutely |totally )*included|include (this|that) (part )?in the video|keep (this|that) (part )?in)\b", re.I)
DEBUG = re.compile(r"\b(note to (the |my )?debugger|dear debugger|debugger,|to the debugger|message to anorak|(that'?s|this is|it'?s) a bug|"
                   r"(doesn'?t|does not|didn'?t|won'?t) work|is broken|fix (this|that|it))\b", re.I)
APP = re.compile(r"\b(oasis|studio|station|shrine|button|panel|plate|agent|tyler|page|window|menu|app|install|demo)\b", re.I)
SHOULD = re.compile(r"\bshould (be|have|not|show|say|work)\b", re.I)
# ONLY AN ADDRESSED NOTE IS CUT (Merge Goat on 3c294f11; Anorak 6 Dec: "precision over recall: when unsure, keep"): a sentence that speaks
# TO someone outside the film (the editor, the debugger, Anorak, Tyler) or an imperative "cut this" / "don't include this". Every other
# match is listed as a possible note and STAYS in the film ('the old approach doesn't work', 'rewind to the start', 'I fix this bug').
ADDRESS = re.compile(r"(\bnote to (the |my )?(editor|debugger)\b|\bdear (editor|debugger)\b|^(editor|debugger)\b[\s,.]|"
                     r"\btyler\b,? (if you'?re |if you are |are you )?listen|\bmessage to (anorak|tyler|the editor|the debugger)\b|"
                     r"^(please |so |okay |ok )?(cut|delete) (this|that)( part| bit| out)?\b|"
                     r"\bdon'?t include (this|that)\b)", re.I)
MAX_SENT = 25.0


def sentences(words):
    """(start, end, text) per spoken sentence: a full stop, a pause over 1.2 s, or MAX_SENT s ends one. words: [(word, start, end)]"""
    out, cur = [], []
    for w in words:
        cur.append(w)
        if re.search(r"[.?!]$", w[0].strip()) or (len(cur) > 1 and w[1] - cur[-2][2] > 1.2) or w[2] - cur[0][1] >= MAX_SENT:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return [(s[0][1], s[-1][2], " ".join(x[0].strip() for x in s), s) for s in out]


def find(words):
    """[{kind: editor|debugger|keep, start, end, text, cut}] in time order"""
    ss = sentences(words)
    notes = []
    skip = -1
    for i, (a, b, t, ws) in enumerate(ss):
        if i == skip:                                # already part of the note before it ("Note to the editor. Make this the title.")
            continue
        if KEEP.search(t):
            notes.append({"kind": "keep", "start": round(a, 2), "end": round(b, 2), "text": t, "cut": False})
            continue
        dbg = DEBUG.search(t) or (SHOULD.search(t) and APP.search(t))
        kind = "editor" if EDITOR.search(t) else ("debugger" if dbg else None)
        if not kind and ADDRESS.search(t):
            kind = "debugger" if re.search(r"debugger|anorak", t, re.I) else "editor"
        if not kind:
            continue
        end, text = b, t
        if re.search(r"\b(note to|message to)\b", t, re.I) and i + 1 < len(ss) and ss[i + 1][0] - b < 1.5 and ss[i + 1][1] - a <= MAX_SENT:
            end, text = ss[i + 1][1], t + " " + ss[i + 1][2]          # "note to the editor." + the instruction itself: ONE note
            skip = i + 1
        m = ADDRESS.search(t)
        if m:                                        # the cut starts AT the address: what he said before it in that sentence stays
            k = len(t[:m.start()].split())
            a = ws[min(k, len(ws) - 1)][1]
        notes.append({"kind": kind, "start": round(a, 2), "end": round(end, 2), "text": text if not m else " ".join(text.split()[k:]),
                      "cut": bool(m)})
    return notes


def at(t):
    return f"{int(t // 60)}:{int(t % 60):02d}"
