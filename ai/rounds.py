"""Sikhaya hua kaam jo har link/row par dohrata hai (skills.py ka "repeat"): ek-ek karke, jab tak list khatam na ho.

Har link ki apni nayi shuruaat hoti hai, taaki pichhle ki baatein na uljhayein. Kaun sa ho chuka, kaun sa chhoda aur abhi kahan hain,
sab skill ke folder ke run.json mein turant likha jaata hai: rukne, "ruko" kehne ya Sara band hone ke baad bhi wahin se aage.
Save se pehle har baar card (hand.js); "Don't save" par ruk kar poochti hai, bataya hua theek karke wahin se aage badhti hai.
"""

import json
import logging
import re
import time

import screen
import skills

log = logging.getLogger("uvicorn.error")
MAX_ITEMS = 100  # ek baar mein; baaki ke liye dobara kaho
STEPS, SECS = 60, 15 * 60  # ek link par itna hi (Save ke card ka intezaar alag)
FRESH = 24 * 3600  # itne purane adhure kaam ko wahin se aage badhate hain
IN_A_ROW = 3

ROUND = """

{name} does these steps again for every item. One item is: {item}. The items are in: {where}.
How to pick the next one: {start}. {marked}
You do exactly ONE item now.{now}
Already handled, never again: {handled}
- item: the exact link or name of the item you are on, copied from the screen, in every step as soon as you know it. item_row: its row number in the list, 0 if it has none.
- status "done": this one item is finished. "stuck": this one item cannot be done (report why); the next one is then tried without you deciding anything.
- status "no_more": only before you have picked an item, when the list itself is on the screen and nothing is left to do ({stop})."""


def _key(item: str, row: int) -> str:
    return f"row {row}" if row > 0 else re.sub(r"[\W_]+", "", re.sub(r"^https?://(www\.)?", "", str(item).lower()))


def _named(x: dict) -> str:
    return " · ".join(p for p in (f"Row {x['row']}" if x.get("row") else "", x.get("item") or "") if p)


class Round:
    """Abhi wala ek item; screen.py har kadam par isse poochta aur ise batata hai."""

    def __init__(self, state: dict, skill: dict, name: str):
        self.state, self.skill, self.name = state, skill, name
        self.now = state["now"] or {"item": "", "row": 0, "saved": False, "done": [], "k": 1}
        state["now"] = self.now

    @property
    def label(self) -> str:
        return _named(self.now)

    @property
    def handled(self) -> list[dict]:
        return self.state["finished"] + self.state["skipped"]

    def prompt(self) -> str:
        r = self.skill["repeat"]
        rows = sorted(x["row"] for x in self.handled if x["row"])
        text = "; ".join(_named(x)[:160] for x in self.handled[-25:]) + (f". All handled rows: {', '.join(map(str, rows))}" if rows else "")
        now = f"\nYou are on this one: {self.label}." if self.label else "\nPick the next one."
        if self.now["saved"]:
            now += " It is ALREADY saved: never save it again, only do the steps that come after saving."
        return ROUND.format(
            name=self.name, item=r["item"], where=r["where"] or "as in the steps", start=r["start"] or "the next one in the list",
            marked=f"Finished ones are marked: {r['marked']}" if r["marked"] else "", stop=r["stop"] or "the list has ended", now=now, handled=text or "(none yet)",
        )

    def saw(self, step: dict) -> str:
        """Model ne bataya kis item par hai. Pehle hi ho chuka ho to shikayat lautao."""
        if self.label:
            return ""
        item = " ".join(str(step.get("item") or "").split())[:300]
        row = step.get("item_row")
        row = row if isinstance(row, int) and 0 < row < 1_000_000 else 0
        if not item and not row:
            return ""
        if _key(item, row) in {_key(x["item"], x["row"]) for x in self.handled}:
            return f"NOT done: {_named({'item': item, 'row': row})} was already handled before. Pick the next one that is left"
        self.now.update(item=item, row=row)
        _save(self.skill, self.state)
        return ""

    def keep(self, done: list[str], k: int) -> None:
        self.now.update(done=done[-40:], k=k)
        _save(self.skill, self.state)

    def without_saving(self, why: str) -> None:
        self.now["why_not"] = why
        _save(self.skill, self.state)

    def saved(self) -> None:
        self.now["saved"] = True
        _save(self.skill, self.state)


# ── Kahan tak hua ────────────────────────────────────────────────────────────


def _file(skill: dict):
    return skills.HOME / skill["id"] / "run.json"


def _save(skill: dict, state: dict) -> None:
    state["updated"] = time.time()
    path = _file(skill)
    if not path.parent.exists():  # skill beech mein mita di gayi
        return
    new = path.with_suffix(".tmp")
    new.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    new.replace(path)


def unfinished(skill: dict) -> dict | None:
    """Adhura kaam jise wahin se aage badha sakte hain."""
    try:
        state = json.loads(_file(skill).read_text(encoding="utf-8"))
        return state if not state["over"] and time.time() - state["updated"] < FRESH else None
    except Exception:
        return None


def progress(skill: dict) -> dict | None:
    """Settings ke liye."""
    s = unfinished(skill)
    return {"finished": len(s["finished"]), "skipped": len(s["skipped"]), "on": _named(s["now"] or {})} if s else None


# ── Karna ────────────────────────────────────────────────────────────────────


def _begin(skill: dict, details: str, name: str, skip: bool, restart: bool) -> tuple[dict, bool]:
    state = None if restart else unfinished(skill)
    if state is None:
        return {"began": time.time(), "details": details, "setup": False, "finished": [], "skipped": [], "now": None, "over": False}, False
    now = state["now"]
    if skip and now:
        if _named(now):
            state["skipped"].append({"item": now["item"], "row": now["row"], "why": f"{name} said to leave it"})
        state["now"] = None
    elif details and now:  # card par "Don't save" ke baad bataya hua: sirf is item ke liye
        now["done"].append(f'{name} told you about this one now, follow it: "{details[:600]}"')
    elif details and details not in state["details"]:
        state["details"] = f"{state['details']} {details}".strip()[-1500:]
    return state, True


async def run(client, node, skill: dict, details: str, name: str, on_ask, ask_first: bool, report=None, count: int = 0, skip: bool = False, restart: bool = False) -> dict:
    """PC ki baari milne ke baad (screen.do_task). Jawab: kitne hue, kitne chhode, aur ruki to kyun."""
    got = await node("hand", act="begin")
    if got.get("error"):
        return got
    state, resumed = _begin(skill, details, name, skip, restart)
    _save(skill, state)
    before = len(state["finished"])

    async def part(which: str, round_=None, tell="") -> dict:
        async def say(sites=None, now: str = ""):
            if report:
                await report(now=f"{tell}{now}")

        steps = skills.guide(skill, which)
        if not steps["steps"]:
            return {"done": True}
        task = screen._line(skills.task(skill, state["details"], name, which), 9000)
        return await screen._run(client, node, task, name, on_ask, ask_first, report=say, long=True, guide={**steps, "round": round_}, begin=False, steps=STEPS, secs=SECS)

    def stopped(why: str, got: dict | None = None) -> dict:
        _save(skill, state)
        more = f" {(got or {}).get('result') or ''} {(got or {}).get('now') or ''}"
        return _answer(skill, state, before, False, why + more, resumed, name, bool((got or {}).get("denied")))

    try:
        if not state["setup"]:
            got = await part("setup", tell="Getting ready. ")
            if not got.get("done"):
                return stopped("Stopped while getting ready, before the first item.", got)
            state["setup"] = True
            _save(skill, state)

        bad = 0
        for _ in range(min(count, MAX_ITEMS) if count > 0 else MAX_ITEMS):
            one = Round(state, skill, name)
            got = await part("each", one, f"#{len(state['finished']) + 1}. ")
            if got.get("no_more"):
                state["now"] = None
                got = await part("end", tell="Finishing. ")
                if not got.get("done"):
                    return stopped("All the items are handled, but the closing steps did not finish.", got)
                state["over"] = True
                _save(skill, state)
                return _answer(skill, state, before, True, "Nothing is left in the list.", resumed, name)
            if got.get("halt"):
                if got.get("denied"):
                    one.now["done"].append(f"You showed it to {name} before saving and {name} said NO: it is NOT saved")
                    one.now["k"] = max(1, one.now["k"] - 1)  # jo bhara tha wahi badalna hoga
                return stopped("", got)
            if not one.label:
                if not got.get("done"):
                    state["now"] = None
                    return stopped("Could not find which item is next.", got)
                one.now["item"] = f"item {len(one.handled) + 1}"
            entry = {"item": one.now["item"], "row": one.now["row"], "saved": one.now["saved"], "why_not": one.now.get("why_not", "")}
            state["now"] = None
            if got.get("done"):
                bad = 0
                state["finished"].append(entry)
            else:
                bad += 1
                state["skipped"].append({**entry, "why": (got.get("result") or got.get("now") or "")[:300]})
            _save(skill, state)
            log.info("rounds: item %d %s", len(one.handled), "done" if got.get("done") else "left out")
            if bad >= IN_A_ROW:
                why = state["skipped"][-1]["why"]
                state["skipped"] = [x for x in state["skipped"][:-bad]] + [x for x in state["skipped"][-bad:] if x["saved"]]  # link ki galti nahi: baad mein phir karne hain
                return stopped(f"{bad} items in a row did not work, so something bigger is wrong. The last one: {why}")
    except Exception as exc:
        log.warning("rounds: %s %s", type(exc).__name__, getattr(exc, "code", ""))
        return stopped("Something did not answer (Google or the PC), so you stopped here.")
    return _answer(skill, state, before, True, "That was as many as were to be done now; more may be left in the list.", resumed, name)


def _answer(skill: dict, state: dict, before: int, ok: bool, why: str, resumed: bool, name: str, denied: bool = False) -> dict:
    new = state["finished"][before:]
    on = state["now"] or {}
    out = [f"{_named(x)} ({'it IS saved, but not finished: ' if x.get('saved') else ''}{x['why']})" for x in state["skipped"]]
    unsaved = [f"{_named(x)} ({x['why_not']})" for x in new if x.get("why_not") and not x["saved"]]
    lines = [
        f"{skill['title']}: {len(new)} finished now" + (f", {len(state['finished'])} in all" if before else "") + f"; {sum(x['saved'] for x in new)} of them saved with your OK.",
        f"Left out {len(out)}: " + "; ".join(out[-10:]) if out else "",
        f"Finished without saving {len(unsaved)}: " + "; ".join(unsaved[-10:]) if unsaved else "",
        f"Stopped at {_named(on)} ({'already saved' if on.get('saved') else 'not saved'})." if _named(on) else "",
        " ".join(why.split())[:900],
    ]
    if ok:
        then = "Tell them the numbers in a few words, and every item you left out and why. Never claim more than these numbers."
    elif denied:
        then = (
            f"It is NOT saved. Ask {name}, in a few words, what to change. With their answer call do_skill again with it in details (you go on from this same item); "
            "if they say to leave this one, call do_skill with skip=true. If it should always be done differently, also call fix_skill."
        )
    else:
        then = (
            "Say plainly how many are finished, where you stopped and why, and what you need. Never say you are still doing it. When they say to go on, call do_skill again: you go on from where you stopped. "
            f"If you did not know how to do a step, offer that they show you that part (start_learning with improves='{skill['title']}')."
        )
    return {"done": ok, "result": "\n".join(x for x in lines if x), "went_on_from_before": resumed, "now": then}
