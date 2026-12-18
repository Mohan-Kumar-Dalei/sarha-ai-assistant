"""Vicky ka office ka kaam seekhna, aur baad mein wahi kaam usi tareeke se khud karna.

Seekhna: Vicky "ye kaam seekho" kehta hai -> electron/learn.js uske click, likhna, keys aur har click ki screen ki tasveer rakhta hai,
aur yahan uski boli hui baatein (samjhana) judti hain. "Ho gaya" -> Gemini sab dekh kar ek "skill" banata hai: kaam ka naam,
kab karna hai, kadam, aur kaun si cheezein har baar badalti hain (jaise party ka naam, rakam).
Karna: do_skill -> skill ke kadam use_computer wale kaam (screen.py) ko diye jaate hain; bhejna/mitana wahi "Allow" se.
Dohrana: jo kaam har link/row par wahi-wahi hota hai (sheet ke links), wo rounds.py ek-ek karke karta hai; Save se pehle hamesha card.
Sudhaarna: galti batao (fix_skill) ya wo hissa dobara dikhao (start_learning improves=...).

Sab kuch sirf isi PC par: .data/skills/<id>/skill.json aur kuch tasveerein. Password kabhi rakha hi nahi jaata.
"""

import asyncio
import difflib
import json
import logging
import os
import re
import shutil
import time
from pathlib import Path
from uuid import uuid4

from google.genai import types

import brain
from config import CHAT_MODELS

log = logging.getLogger("uvicorn.error")

DATA = Path(os.getenv("SARHA_DATA") or Path(__file__).resolve().parents[1] / ".data")
HOME = DATA / "skills"
MAX_PICS = 24
PARTS = ("setup", "each", "end")
# Is kadam par kuch pakka save/jama hota hai: model nishaan lagana bhool jaaye to bhi
SAVES = re.compile(r"\b(save|submit|publish|deploy)\b|\b(click|press)\b[^.]{0,20}\b(update|apply|confirm)\b", re.I)

# Abhi chal rahi seekh: naam, kab shuru hui, Vicky ne kya-kya bola, aur kis purani skill ko sudhaarna hai
current: dict | None = None


def heard(text: str) -> None:
    """Call mein Vicky ki boli hui baat (seekhte waqt samjhana)."""
    if current is not None and (t := str(text or "").strip()):
        said = current["said"]
        at = round(time.monotonic() - current["began"], 1)
        if said and at - said[-1][0] < 4:
            said[-1] = (said[-1][0], f"{said[-1][1]} {t}"[-600:])
        else:
            said.append((at, t[:600]))


# ── Rakhna ───────────────────────────────────────────────────────────────────


def _load(folder: Path) -> dict | None:
    try:
        return json.loads((folder / "skill.json").read_text(encoding="utf-8"))
    except Exception:
        return None


def all_skills() -> list[dict]:
    if not HOME.exists():
        return []
    found = [s for f in HOME.iterdir() if f.is_dir() and (s := _load(f))]
    return sorted(found, key=lambda s: s.get("updated", 0), reverse=True)


def get(skill_id: str) -> dict | None:
    if not re.fullmatch(r"[a-f0-9]{12}", str(skill_id or "")):
        return None
    return _load(HOME / skill_id)


def find(words: str) -> dict | None:
    """Naam ya baat se skill dhoondho ("invoice wala kaam" -> "Make a sales invoice in Tally")."""
    skills = all_skills()
    if not skills:
        return None
    if s := get(words):
        return s
    w = str(words or "").lower().strip()
    best, score = None, 0.0
    for s in skills:
        names = [s.get("title", ""), s.get("taught_as", ""), s.get("when", "")]
        for n in names:
            n = n.lower()
            if not n:
                continue
            r = difflib.SequenceMatcher(None, w, n).ratio()
            common = len(set(re.findall(r"\w{3,}", w)) & set(re.findall(r"\w{3,}", n)))
            r += 0.25 * common
            if w and (w in n or n in w):
                r += 0.5
            if r > score:
                best, score = s, r
    return best if score >= 0.45 or len(skills) == 1 and w in ("", "it", "that", "wo", "woh", "ye", "same") else None


def save(skill: dict) -> dict:
    skill["updated"] = time.time()
    folder = HOME / skill["id"]
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "skill.json").write_text(json.dumps(skill, ensure_ascii=False, indent=1), encoding="utf-8")
    return skill


def remove(skill_id: str) -> bool:
    if not get(skill_id):
        return False
    shutil.rmtree(HOME / skill_id, ignore_errors=True)
    return True


def edit(skill_id: str, changes: dict) -> dict | None:
    """Settings se: naam, kab, kadam (text) badalna."""
    s = get(skill_id)
    if not s:
        return None
    if t := str(changes.get("title") or "").strip():
        s["title"] = t[:80]
    if "when" in changes:
        s["when"] = str(changes["when"] or "")[:300]
    if isinstance(changes.get("steps"), list):
        left = list(s.get("steps", []))
        steps = []
        for text in changes["steps"][:60]:
            text = str(text or "").strip()[:400]
            if not text:
                continue
            # Line badhi ya hati ho to bhi tasveer, hissa aur "save" ka nishaan sahi kadam ke saath rahe
            same = max(left, key=lambda x: difflib.SequenceMatcher(None, x["do"], text).ratio(), default=None)
            if same and difflib.SequenceMatcher(None, same["do"], text).ratio() >= 0.6:
                left.remove(same)
            else:
                same = {"picture": "", "careful": False, "part": steps[-1].get("part", "") if steps else (left[0].get("part", "") if left else "")}
            steps.append({**same, "do": text, "save": bool(same.get("save") or SAVES.search(text))})
        s["steps"] = _in_order(steps, bool(s.get("repeat")))
        s["version"] = s.get("version", 1) + 1
    return save(s)


# ── Gemini se samajhna ───────────────────────────────────────────────────────

S = types.Schema
T = types.Type
SKILL_SCHEMA = S(
    type=T.OBJECT,
    properties={
        "title": S(type=T.STRING),
        "when": S(type=T.STRING),
        "summary": S(type=T.STRING),
        "app": S(type=T.STRING),
        "inputs": S(type=T.ARRAY, items=S(type=T.OBJECT, properties={"name": S(type=T.STRING), "ask": S(type=T.STRING), "example": S(type=T.STRING)}, required=["name", "ask"])),
        "steps": S(type=T.ARRAY, items=S(type=T.OBJECT, properties={"do": S(type=T.STRING), "picture": S(type=T.STRING), "careful": S(type=T.BOOLEAN), "save": S(type=T.BOOLEAN), "part": S(type=T.STRING, enum=list(PARTS))}, required=["do", "save", "part"])),
        "repeat": S(type=T.OBJECT, properties={k: S(type=T.STRING) for k in ("item", "where", "start", "marked", "stop")}, required=["item", "where", "start", "marked", "stop"]),
        "rules": S(type=T.ARRAY, items=S(type=T.STRING)),
        "done_when": S(type=T.STRING),
        "tips": S(type=T.ARRAY, items=S(type=T.STRING)),
        "unclear": S(type=T.ARRAY, items=S(type=T.STRING)),
    },
    required=["title", "when", "summary", "steps", "done_when"],
)

LEARN = """\
{name} just showed you, Sara, how they do one of their office tasks on their Windows PC, so that next time you can do it yourself, the same way.
They called it: "{taught}".
Below is exactly what they did, in order (seconds from the start), and what they said or wrote to you while doing it. Their explanations are the most important part: \
they tell you WHY, what to look at, and what to do in other cases. Pictures of their screen are attached; \
each is taken at a click, and the click spot is given as (x, y) on a 0-1000 grid of that picture.

{timeline}

Turn this into a skill you can follow later:
- title: a short clear name for the task, in English (e.g. "Make a sales invoice in Tally").
- when: when to use it: what they might say to ask for it, in English (and the Hinglish words they used).
- summary: one or two lines: what the task achieves.
- app: the main program or website.
- repeat: fill it if this work is done one by one for many items (the links or rows of a sheet, articles, files), even if they showed only ONE item. \
item: what one item is ("one link"); where: the tab or file and the column that has them, by its title; start: how to pick the next one; \
marked: how a finished one is marked, if they mark it, otherwise empty; stop: how you know there are none left. Leave every field empty if the task is done just once.
- part, for every step: "setup" for what is done once before the first item (opening the sheet and pages), "each" for what is done for every item, from opening that item to marking it finished, \
"end" for what is done once after the last one. Write the "each" steps only once, in general words ("the next link", never this one link). If there is no repeat, every step is "each".
- Keep real work steps: copying a value (and from where), pasting it (and where), which row or cell, which button, and every change of tab or window: name the tab by its title.
- rules: how they decide. Everything they explained of the kind "if you see this, do that", what is right and what is wrong, what to write in which case, when to leave an item. \
One rule per line, in English, complete and exact; the words or values to write stay exactly as they said them. Never make up a rule.
- inputs: the things that will be DIFFERENT each time (a customer's name, an amount, a date, a file, the person to send to). \
Values typed by them that are clearly one-time details are inputs; menu names, fixed folders and fixed settings are not. \
name: short (e.g. "Party name"); ask: the question to ask them for it; example: the value they used this time.
- steps: every real step in order, so that someone who has never seen this PC could do it: \
which window or app, which button/menu/field by its exact name, what to type (write {{Input name}} where an input goes), which key. \
Merge tiny steps (several scrolls, a click into a field and then typing) into one clear step. Drop mistakes they undid and steps that did nothing. \
picture: the picture file (like "07.jpg") taken at that step's click, for every step that has one (it guides you later). careful: true if this step sends, submits, saves over, deletes, pays or cannot be undone. \
save: true for the step that presses Save, Submit, Update, Publish or anything else that makes the work final; {name} is shown the work and asked before that step, every time. \
Make that press a step of its own. Showing them the work before saving happens by itself: never write it as a step or a rule.
- done_when: how the screen looks when the task is finished.
- tips: the useful things they said (why, what to watch out for), in short English.
- unclear: questions, only if something important is really unclear (for example a step was skipped, a value's meaning is unknown, or they chose something and you do not know how to choose for the next item). Otherwise empty.
Write only what they did; do not invent steps. Text marked (secret) was a password or code: never store it; that step says "{name} types the password themselves"."""

IMPROVE = """
You already knew this task; this is what you knew before (as JSON):
{old}
They showed it again now ({why}). Update the skill: keep what is still right, change what they did differently, add what was missing. \
Their new way wins where the two differ."""

KNOWN = ("title", "when", "summary", "app", "inputs", "steps", "repeat", "rules", "done_when", "tips")

FIX = """\
This is how you, Sara, do one of {name}'s office tasks (as JSON):
{old}

{name} corrected you: "{correction}"
Change the skill so it follows their correction exactly; keep everything else as it was. Return the whole updated skill."""


def _timeline(events: list[dict], said: list[tuple]) -> tuple[str, list[str]]:
    lines: list[tuple[float, str]] = []
    pics: list[str] = []
    for e in events:
        where = f' in "{e["window"]}"' if e.get("window") else ""
        app = f" ({e['app']})" if e.get("app") else ""
        thing = f'{e.get("what") or "spot"} "{e["name"]}"' if e.get("name") else (e.get("what") or "a spot")
        if e["t"] == "click":
            pic = f' [picture {e["frame"]}, at ({e.get("px")}, {e.get("py")})]' if e.get("frame") else ""
            if e.get("frame"):
                pics.append(e["frame"])
            lines.append((e["at"], f"{e['button']} click on {thing}{where}{app}{pic}"))
        elif e["t"] == "type":
            text = "(secret)" if e.get("secret") else json.dumps(e.get("text", ""), ensure_ascii=False)
            lines.append((e["at"], f"typed {text} into {thing}{where}{app}"))
        elif e["t"] == "key":
            copied = f' (copied: {json.dumps(e["copied"], ensure_ascii=False)})' if e.get("copied") else ""
            lines.append((e["at"], f"pressed {e['key']}{where}{copied}"))
        elif e["t"] == "note":
            lines.append((e["at"], f'{{name}} explained this step to you in writing: {json.dumps(e.get("text", ""), ensure_ascii=False)}'))
        elif e["t"] == "scroll":
            lines.append((e["at"], f"scrolled {e['dir']} {e.get('times', 1)}x"))
    for at, text in said:
        lines.append((at, f'{{name}} said: "{text}"'))
    lines.sort(key=lambda x: x[0])
    return "\n".join(f"{at:6.1f}s  {t}" for at, t in lines), pics


def _pick(pics: list[str], n: int) -> list[str]:
    if len(pics) <= n:
        return pics
    step = len(pics) / n
    return [pics[int(i * step)] for i in range(n)]


async def _ask(client, parts: list, schema=SKILL_SCHEMA) -> dict:
    config = types.GenerateContentConfig(response_mime_type="application/json", response_schema=schema, temperature=0.2)
    problem: Exception | None = None
    for model in [*brain.alive(CHAT_MODELS), *CHAT_MODELS][:3]:
        try:
            got = await asyncio.wait_for(client.aio.models.generate_content(model=model, contents=parts, config=config), 90)
            return json.loads(got.text)
        except Exception as exc:
            brain.failed(model, exc)
            problem = exc
            log.warning("skills: %s on %s", type(exc).__name__, model)
    raise problem or RuntimeError("no model")


def _in_order(steps: list[dict], repeats: bool) -> list[dict]:
    """Pehle taiyaari, phir har item ke kadam, phir aakhri; dohrana na ho to sab ek hi hissa."""
    if not repeats:
        return [{**s, "part": ""} for s in steps]
    steps = [{**s, "part": s.get("part") if s.get("part") in PARTS else "each"} for s in steps]
    return sorted(steps, key=lambda s: PARTS.index(s["part"]))


def _clean(got: dict, frames: set[str]) -> dict:
    steps = []
    again = {k: str((got.get("repeat") or {}).get(k) or "").strip()[:300] for k in ("item", "where", "start", "marked", "stop")}
    if not again["item"] or again["item"].lower() in ("none", "n/a") or not any(s.get("part") == "each" for s in got.get("steps") or []):
        again = None
    for st in got.get("steps") or []:
        do = str(st.get("do") or "").strip()[:400]
        if do:
            pic = str(st.get("picture") or "").strip()
            steps.append({"do": do, "picture": pic if pic in frames else "", "careful": bool(st.get("careful")), "save": bool(st.get("save") or (st.get("careful") and SAVES.search(do))), "part": st.get("part")})
    return {
        "title": str(got.get("title") or "").strip()[:80] or "Office task",
        "when": str(got.get("when") or "").strip()[:300],
        "summary": str(got.get("summary") or "").strip()[:400],
        "app": str(got.get("app") or "").strip()[:80],
        "inputs": [{"name": str(i.get("name") or "")[:40], "ask": str(i.get("ask") or "")[:160], "example": str(i.get("example") or "")[:120]} for i in (got.get("inputs") or [])[:12] if i.get("name")],
        "steps": _in_order(steps[:60], bool(again)),
        "repeat": again,
        "rules": [str(t).strip()[:300] for t in (got.get("rules") or [])[:24] if str(t).strip()],
        "done_when": str(got.get("done_when") or "").strip()[:300],
        "tips": [str(t)[:200] for t in (got.get("tips") or [])[:12]],
        "unclear": [str(t)[:200] for t in (got.get("unclear") or [])[:5]],
    }


async def build(client, lesson: dict, said: list[tuple], name: str, old: dict | None = None) -> dict:
    """Recording (learn.js) + boli hui baatein -> skill. old: sudhaarni ho to purani skill."""
    events = lesson.get("events") or []
    timeline, pics = _timeline(events, said)
    timeline = timeline.replace("{name}", name)
    chosen = _pick(pics, MAX_PICS)
    lesson_dir = Path(lesson.get("dir") or "")
    parts: list = []
    for f in chosen:
        p = lesson_dir / f
        if p.exists():
            parts += [types.Part(text=f"Picture {f}:"), types.Part(inline_data=types.Blob(data=p.read_bytes(), mime_type="image/jpeg"))]
    prompt = LEARN.format(name=name, taught=lesson.get("name") or "", timeline=timeline or "(nothing was recorded)")
    if old:
        brief = {k: old.get(k) for k in KNOWN}
        prompt += IMPROVE.format(old=json.dumps(brief, ensure_ascii=False), why=old.get("_why") or "to teach you better")
    got = _clean(await _ask(client, [*parts, types.Part(text=prompt)]), set(chosen))

    skill_id = old["id"] if old else uuid4().hex[:12]
    folder = HOME / skill_id
    folder.mkdir(parents=True, exist_ok=True)
    # Sirf wahi tasveerein rakho jo kisi kadam ki hain (Settings mein dikhti hain)
    used = {s["picture"] for s in got["steps"] if s["picture"]}
    prefix = f"v{(old or {}).get('version', 0) + 1}-"
    for s in got["steps"]:
        if s["picture"] and (lesson_dir / s["picture"]).exists():
            shutil.copyfile(lesson_dir / s["picture"], folder / f"{prefix}{s['picture']}")
            s["picture"] = f"{prefix}{s['picture']}"
    keep = {s["picture"] for s in got["steps"] if s["picture"]}
    for f in folder.glob("*.jpg"):
        if f.name not in keep:
            f.unlink(missing_ok=True)
    shutil.rmtree(lesson_dir, ignore_errors=True)
    log.info("skills: learned '%s' (%d steps, %d inputs, %d pictures, %d events)", got["title"], len(got["steps"]), len(got["inputs"]), len(used), len(events))
    return save({
        **(old or {}),
        **got,
        "id": skill_id,
        "taught_as": (old or {}).get("taught_as") or str(lesson.get("name") or "")[:80],
        "created": (old or {}).get("created") or time.time(),
        "version": (old or {}).get("version", 0) + 1,
        "times_done": (old or {}).get("times_done", 0),
    })


async def correct(client, skill: dict, correction: str, name: str) -> dict:
    brief = {k: skill.get(k) for k in KNOWN}
    got = _clean(await _ask(client, [types.Part(text=FIX.format(name=name, old=json.dumps(brief, ensure_ascii=False), correction=correction[:800]))]), {s.get("picture") for s in skill.get("steps", []) if s.get("picture")})
    return save({**skill, **got, "unclear": [], "version": skill.get("version", 1) + 1})


# ── Karna ────────────────────────────────────────────────────────────────────


def missing(skill: dict, details: str) -> list[dict]:
    """Is baar ke liye zaroori cheezein jo abhi nahi batayi gayin (andaaza: details khaali)."""
    return skill.get("inputs", []) if not str(details or "").strip() else []


def _part(skill: dict, part: str) -> list[dict]:
    return [s for s in skill.get("steps", []) if not part or s.get("part") == part]


ONLY = {
    "setup": "Now do ONLY the preparation, once. The items themselves come later: do not start on any of them.",
    "each": "The preparation is done. Now do ONE item only, from opening it to marking it finished; then it is complete. Never start on a second one.",
    "end": "All the items are finished. Now do ONLY these closing steps, once.",
}


def task(skill: dict, details: str, name: str, part: str = "") -> str:
    """part: dohrane wale kaam (rounds.py) ka ek hissa; khaali: poora kaam."""
    steps = "\n".join(f"{i}. {s['do']}{' (careful: check it before doing)' if s.get('careful') else ''}" for i, s in enumerate(_part(skill, part), 1))
    rules = "\n".join(f"- {r}" for r in skill.get("rules") or [])
    tips = "\n".join(f"- {t}" for t in skill.get("tips", []))
    inputs = ", ".join(f"{{{i['name']}}}" for i in skill.get("inputs", []))
    return (
        f'Do {name}\'s office task "{skill["title"]}" the same way {name} taught you. Goal: {skill.get("summary", "")}\n'
        f"Main app: {skill.get('app') or 'as in the steps'}.\n"
        f"{name}'s steps, in order (the screen may look a little different now: find the same things by their names; if a window is already open, use it):\n{steps}\n"
        + (f"Values for this time (use them wherever a step has {inputs}): {details}\n" if inputs else (f"Extra details for this time: {details}\n" if details else ""))
        + (f"How {name} decides (follow these exactly; if none of them fits what you see, say stuck and what you see, never guess):\n{rules}\n" if rules else "")
        + (f"Tips from {name}:\n{tips}\n" if tips else "")
        + (f"{ONLY[part]}\n" if part else f"It is finished when: {skill.get('done_when') or 'all steps are done'}.\n")
        + f"If a step cannot be done the way {name} showed (something is missing or very different), say stuck and say exactly at which step and what you see."
    )


def guide(skill: dict, part: str = "") -> dict:
    """screen.py ke liye: kadam, aur har kadam par Vicky ki screen ki tasveer (jahan ho)."""
    folder = HOME / skill["id"]
    pics = []
    steps = _part(skill, part)
    for st in steps:
        f = folder / st["picture"] if st.get("picture") else None
        pics.append(f.read_bytes() if f and f.exists() else None)
    return {"steps": [st["do"] for st in steps], "pics": pics, "saves": [bool(st.get("save")) for st in steps]}


def done_once(skill_id: str) -> None:
    if s := get(skill_id):
        s["times_done"] = s.get("times_done", 0) + 1
        s["last_done"] = time.time()
        save(s)


def brief(s: dict) -> dict:
    """Gemini ko list mein dikhane ke liye."""
    return {"id": s["id"], "title": s.get("title"), "when": s.get("when"), "needs": [i["name"] for i in s.get("inputs", [])], "steps": len(s.get("steps", [])), **({"repeats_for": s["repeat"]["item"]} if s.get("repeat") else {})}


def known_line() -> str:
    """System prompt ke liye: kaunse kaam seekhe hain (do_skill kab bulana hai)."""
    found = all_skills()[:20]
    if not found:
        return ""
    return "\nOFFICE TASKS YOU LEARNED from them (use do_skill when they ask for one): " + "; ".join(f'"{s.get("title")}" ({_short(s.get("when"))})' for s in found) + "\n"


def _short(text) -> str:
    t = " ".join(str(text or "").split())
    return t[:110] + ("…" if len(t) > 110 else "")
