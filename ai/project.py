"""Code projects banana aur badalna: React (Vite + Tailwind), MERN (React + Express + MongoDB), Node API.

Asli kaam electron/projects.js karta hai (files, npm install, dev server, VS Code). Yahan:
code likhwana (kai files ek saath), packages chunna, dev server ki galti dikhe to khud theek karna (2 baar tak),
aur yaad rakhna ki kaunsa project kahan hai (.data/projects.json).
"""

import asyncio
import base64
import difflib
import json
import logging
import os
import re
import time
from pathlib import Path

from google.genai import types

import brain
from config import CHAT_MODELS, CODE_MODELS, openrouter_key

log = logging.getLogger("uvicorn.error")

DATA = Path(os.getenv("SARHA_DATA") or Path(__file__).resolve().parents[1] / ".data")
LIST = DATA / "projects.json"
HOME_FOLDER = "Desktop/Sarha Projects"
MAX_FIXES = 2

# ── Yaad: kaunsa project kahan ───────────────────────────────────────────────


def known() -> list[dict]:
    try:
        return json.loads(LIST.read_text(encoding="utf-8"))
    except Exception:
        return []


def remember(p: dict) -> None:
    rest = [x for x in known() if x["path"].lower() != p["path"].lower()]
    LIST.parent.mkdir(parents=True, exist_ok=True)
    LIST.write_text(json.dumps([{**p, "used": time.time()}, *rest][:40], ensure_ascii=False, indent=1), encoding="utf-8")


def find(words: str) -> dict | None:
    items = known()
    if not items:
        return None
    w = str(words or "").lower().strip()
    if not w or w in ("it", "this", "that", "wo", "woh", "ye", "yeh", "same", "last", "project"):
        return items[0]  # sabse naya
    best, score = None, 0.0
    for p in items:
        for n in (p["title"].lower(), p["path"].lower().rsplit("/", 1)[-1]):
            r = difflib.SequenceMatcher(None, w, n).ratio() + (0.5 if w in n or n in w else 0)
            if r > score:
                best, score = p, r
    return best if score >= 0.5 else None


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(s or "my-app").lower()).strip("-")[:40] or "my-app"


# ── Code likhwana ────────────────────────────────────────────────────────────

KINDS = {
    "react": "React 19 + Vite 7 + Tailwind CSS v4 (via @tailwindcss/vite; src/index.css already has @import \"tailwindcss\"). Entry src/main.jsx renders <App/> from src/App.jsx. "
    "There is NO backend and no /api: keep all data (products, menu, posts...) in src/data/*.js and import it; never fetch('/api/...') or axios to /api.",
    "mern": "MERN: client/ is React 19 + Vite 7 + Tailwind CSS v4 (client/src/main.jsx renders client/src/App.jsx; the Vite dev server proxies /api to the Express server, "
    "so the client calls fetch('/api/...')). server/ is Express 5 + Mongoose 8, ES modules, entry server/src/index.js (already has cors, express.json, "
    "GET /api/health and the MongoDB connection from MONGO_URL, default local MongoDB). Put models in server/src/models/, routes in server/src/routes/ and mount them in index.js.",
    "node": "Node.js API: Express 5 + Mongoose 8, ES modules, entry src/index.js (already has cors, express.json, GET /api/health and the MongoDB connection).",
}

WRITE = """\
You are a senior full-stack developer. Write the code for this project, complete and working on the first run, with no placeholders or TODOs.

Project: {title}
Stack (already set up for you, do not rewrite the setup files): {stack}
Files that already exist:
{existing}

What they want:
{want}{guide}

Rules:
- Output every file you create or change, in FULL, in exactly this format (nothing outside it):
=== FILE: path/from/project/root ===
(the whole file)
=== END ===
- Then one last line: PACKAGES client: name1 name2 | server: name3   (only extra npm packages your code imports; leave empty if none; use exact real names such as gsap, framer-motion, lucide-react, react-router-dom, axios, bcryptjs, jsonwebtoken).
- Do not output package.json, vite.config.js, index.html or main.jsx unless you must change them. Never output node_modules or lock files.
- JavaScript with JSX in .jsx files (no TypeScript). Use Tailwind classes for styling; extra CSS only in src/index.css (keep its first line @import "tailwindcss";).
- Split the UI into components in src/components/ (one per file, default export). Real, specific content for the subject; never lorem ipsum. No broken images: inline SVG, gradients, or https://images.unsplash.com photos only.
- It must look premium: a clear visual idea, a strong hero, well designed sections, hover and focus states, smooth animations (respect prefers-reduced-motion), responsive, accessible.
- For MERN: real models and REST routes for the data, the client really calls them with loading and error states, and seeds a few example records if the collection is empty."""

EDIT = """\
You are a senior full-stack developer working on an existing project. Make exactly this change, keeping everything else working{same}:
{want}{guide}

Stack: {stack}
Current files:
{files}

Output ONLY the files you change or add, each in FULL, in exactly this format:
=== FILE: path/from/project/root ===
(the whole file)
=== END ===
Then one last line: PACKAGES client: ... | server: ...   (extra npm packages your change imports; empty if none)."""

FIX = """\
The project does not run. Fix it. Here are the errors from the dev server:
<errors>
{errors}
</errors>
Stack: {stack}
Current files:
{files}

Output ONLY the files you change, each in FULL, in exactly this format:
=== FILE: path/from/project/root ===
(the whole file)
=== END ===
Then one last line: PACKAGES client: ... | server: ...   (only if a missing package caused the error)."""

# ── ApexUI design skills (Vicky ka apna npm package apex-ui-kit; files ai/apexui/ mein) ──
STYLE_DIR = Path(__file__).parent / "apexui"
STYLES = {
    "apexui": "ApexUI (premium website method)",
    "luxurypremium": "ApexUI luxury premium (ivory and charcoal, serif, slow motion)",
    "simplepremium": "ApexUI simple premium (calm product UI for apps and dashboards)",
    "premiumbrand": "ApexUI premium brand store (3D products, scroll story)",
}
STYLE_WORDS = [
    ("luxurypremium", r"luxury\s*-?\s*premium"),
    ("simplepremium", r"simple\s*-?\s*premium"),
    ("premiumbrand", r"premium\s*-?\s*brand"),
    ("apexui", r"apex\s*-?\s*ui|apex\s*-?\s*ui\s*-?\s*kit"),
]


def pick_style(*texts: str) -> str:
    """'luxury premium command', '/luxurypremium', 'apexui skill' -> style ka naam; warna ''."""
    text = " ".join(t for t in texts if t).lower()
    for name, words in STYLE_WORDS:
        if re.search(words, text):
            return name
    return ""


def _skill_file(path: Path, want: str) -> str:
    text = path.read_text(encoding="utf-8")
    text = re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S)  # frontmatter
    return text.replace("$ARGUMENTS", want).replace(".claude/skills/apexui/references/", "references/")


def style_guide(style: str, want: str) -> str:
    """Skill ki saari hidayat ek prompt mein, jaise Claude Code use padhta."""
    if style not in STYLES or not (STYLE_DIR / "apexui" / "SKILL.md").exists():
        return ""
    parts = []
    if style != "apexui":
        parts.append(f"## The /{style} skill (follow it first)\n" + _skill_file(STYLE_DIR / style / "SKILL.md", want))
        for f in sorted((STYLE_DIR / style).rglob("*")):
            if f.is_file() and f.name != "SKILL.md" and f.suffix in (".md", ".jsx", ".js", ".mjs", ".css"):
                parts.append(f"### {style}/{f.relative_to(STYLE_DIR / style).as_posix()}\n" + _skill_file(f, want))
    parts.append("## The apexui skill (the full method)\n" + _skill_file(STYLE_DIR / "apexui" / "SKILL.md", want))
    for f in sorted((STYLE_DIR / "apexui" / "references").glob("*.md")):
        parts.append(f"### references/{f.name}\n" + _skill_file(f, want))
    return (
        f"\n\nDESIGN SKILL: the user asked for {STYLES[style]}. It is their own design system; follow it exactly, "
        "it wins over any style rule above. You cannot run commands or take screenshots: wherever it says to run "
        "`npx apex-ui-kit add ...`, write that component's code yourself in src/components/ in the same spirit; skip steps about "
        "screenshots, terminals and installing the skill. Do the design note and copy in your head, then output the code. "
        "Fonts: load Google Fonts with an @import at the top of src/index.css (before @import \"tailwindcss\";). "
        "The theme no-flash script goes in index.html (output it in full if you change it).\n<skill>\n"
        + "\n\n".join(parts)
        + "\n</skill>"
    )


FILE_RE = re.compile(r"^=== FILE: (.+?) ===\s*\n(.*?)\n=== END ===", re.S | re.M)


def parse(text: str) -> tuple[dict, dict]:
    files = {}
    for path, body in FILE_RE.findall(text):
        path = path.strip().strip("`").replace("\\", "/").lstrip("./")
        body = re.sub(r"^```[\w+-]*\n(.*?)\n?```\s*$", r"\1", body.strip("\n"), flags=re.S)
        if path and ".." not in path.split("/"):
            files[path] = body + "\n"
    packages = {"client": [], "server": []}
    if m := re.search(r"^PACKAGES\s*(.*)$", text, re.M):
        line = m.group(1)
        for part in line.split("|"):
            side, _, names = part.partition(":")
            side = "server" if "server" in side.lower() else "client"
            packages[side] += [n.strip(",;`") for n in names.split() if n.strip(",;`")]
    return files, packages


def _stack(kind: str) -> str:
    return KINDS.get(kind, KINDS["react"])


def _show(files: dict, limit: int = 90_000) -> str:
    out, used = [], 0
    for path, body in sorted(files.items(), key=lambda x: ("package" not in x[0], x[0])):
        if used + len(body) > limit:
            out.append(f"=== FILE: {path} === (too long to show)")
            continue
        used += len(body)
        out.append(f"=== FILE: {path} ===\n{body.rstrip()}\n=== END ===")
    return "\n".join(out)


async def _write(client, prompt: str) -> str:
    """Bada code: pehle Gemini (tez, ~1 minute), na chale to OpenRouter ke free code models."""
    problem: Exception | None = None
    for name in [*brain.alive(CHAT_MODELS), CHAT_MODELS[0]][:2]:
        try:
            config = types.GenerateContentConfig(temperature=0.2, max_output_tokens=60000)
            got = await asyncio.wait_for(client.aio.models.generate_content(model=name, contents=prompt, config=config), 200)
            if "=== FILE:" in (got.text or ""):
                return got.text
        except Exception as exc:
            brain.failed(name, exc)
            problem = exc
            log.warning("project: %s on %s", type(exc).__name__, name)
    try:
        from langchain_openrouter import ChatOpenRouter

        key = openrouter_key()
        for name in CODE_MODELS if brain.alive(["openrouter"]) else []:
            try:
                model = ChatOpenRouter(model=name, api_key=key, app_url=None, app_title=None, request_timeout=150_000, max_retries=0, temperature=0.2)
                async with asyncio.timeout(160):
                    got = str(getattr(await model.ainvoke([("human", prompt)]), "text", "") or "")
                if "=== FILE:" in got:
                    return got
            except Exception as exc:
                brain.failed("openrouter", exc)
                problem = exc
                log.warning("project: %s on %s", type(exc).__name__, name)
    except Exception as exc:
        problem = problem or exc
    raise problem or RuntimeError("no code")


def fit(kind: str, files: dict, packages: dict) -> tuple[dict, dict]:
    """Sirf us tarah ke project ki jagah wali files aur packages (React mein server.js nahi)."""
    places = {"react": ("src/", "public/", "index.html"), "mern": ("client/", "server/"), "node": ("src/",)}[kind]
    files = {k: v for k, v in files.items() if k.startswith(places) or k == "README.md"}
    if kind == "react":
        packages = {"client": packages.get("client", []), "server": []}
    elif kind == "node":
        packages = {"client": [], "server": packages.get("server", []) + packages.get("client", [])}
    return files, packages


# ── Pura kaam ───────────────────────────────────────────────────────────────


API_CALL = re.compile(r"""(?:fetch|axios(?:\.\w+)?)\(\s*[`'"]/api""")


async def _problems(node, p: dict) -> str:
    """Chalte server ki jaanch + aisi galti jo page khulne par hi dikhti (React project mein /api bulana)."""
    base = {"path": p["path"], "kind": p["kind"]}
    seen = await node("project", wait=60, op="check", **base)
    if not seen.get("ok"):
        return seen.get("problems", "") or "The page does not load."
    if p["kind"] == "react":
        files = (await node("project", wait=30, op="read", **base)).get("files", {})
        bad = [f for f, body in files.items() if f.startswith("src/") and API_CALL.search(body or "")]
        if bad:
            return (f"{', '.join(bad)} call /api, but this React project has no server, so the page shows a JSON error. "
                    "Move that data into src/data/*.js, import it and filter it in the browser; remove every /api call.")
    return ""


async def _run_and_fix(client, node, p: dict, report) -> dict:
    """npm install -> dev server -> jaanch; galti ho to code theek karke dobara (MAX_FIXES tak)."""
    base = {"path": p["path"], "kind": p["kind"]}
    for attempt in range(MAX_FIXES + 1):
        await report(now="Installing packages (npm install)")
        got = await node("project", wait=620, op="install", **base)
        if got.get("error"):
            errors = f"{got['error']}\n{got.get('log', '')}"
        else:
            await report(now="Starting the dev server")
            got = await node("project", wait=90, op="run", **base)
            if got.get("error"):
                errors = f"{got['error']}\n{got.get('log', '')}"
            else:
                url = got.get("url", "")
                await asyncio.sleep(1.5)
                errors = await _problems(node, p)
                if not errors:
                    return {"running": True, "url": url, "api": got.get("api", ""), "fixed_times": attempt}
        log.info("project: problem (try %d): %s", attempt + 1, errors[:200].replace("\n", " "))
        if attempt == MAX_FIXES:
            return {"running": False, "errors": errors[-1500:]}
        await report(now=f"Fixing an error (try {attempt + 1})")
        files = (await node("project", wait=30, op="read", **base)).get("files", {})
        try:
            fix, packages = fit(p["kind"], *parse(await _write(client, FIX.format(errors=errors[-5000:], stack=_stack(p["kind"]), files=_show(files)))))
        except Exception as exc:
            return {"running": False, "errors": errors[-1500:], "note": f"Could not write a fix ({type(exc).__name__})."}
        await node("project", wait=30, op="write", files=fix, packages=packages, **base)
    return {"running": False}


REVIEW = """\
You are a top web design director. These are screenshots of a website that was just built ({title}: {want}).
First picture: the whole desktop page (scaled down). Second picture: the first screen on a phone.
List the most important problems that keep it from looking premium and professional, most important first, at most 8, each one line,
concrete and fixable in code: broken or empty images, text that is hard to read (low contrast, too small, overlapping), sections that look empty or
unfinished, poor spacing or alignment, a weak hero, cramped or broken phone layout, inconsistent colours or fonts, missing hover states, plain blocks
that need more visual design. If it already looks excellent, answer exactly: LOOKS GREAT"""


async def _review(client, node, p: dict, report) -> str:
    """Bani hui site ki tasveer le kar design director jaisi jaanch: kya kami hai (khaali = sab achha)."""
    if p["kind"] == "node":
        return ""
    await report(now="Looking at the site like a designer")
    shot = await node("project", wait=60, op="shot", path=p["path"], kind=p["kind"])
    if shot.get("error") or not shot.get("desktop"):
        return ""
    parts = [types.Part.from_bytes(data=base64.b64decode(shot[k]), mime_type="image/jpeg") for k in ("desktop", "mobile") if shot.get(k)]
    for name in [*brain.alive(CHAT_MODELS), CHAT_MODELS[0]][:2]:
        try:
            got = await asyncio.wait_for(client.aio.models.generate_content(model=name, contents=[*parts, REVIEW.format(title=p["title"], want=p.get("want", "")[:600])]), 90)
            text = (got.text or "").strip()
            return "" if not text or "LOOKS GREAT" in text.upper()[:40] else text[:2500]
        except Exception as exc:
            brain.failed(name, exc)
    return ""


async def _polish(client, node, p: dict, report) -> dict | None:
    """Ek round: tasveer dekh kar mili kamiyan theek karo, phir dobara chalne ki jaanch. Kuch na badla to None."""
    issues = await _review(client, node, p, report)
    if not issues:
        return None
    log.info("project: design review: %s", issues[:300].replace("\n", " | "))
    await report(now="Polishing the design")
    base = {"path": p["path"], "kind": p["kind"]}
    files = (await node("project", wait=30, op="read", **base)).get("files", {})
    want = "Fix these design problems a design director found in screenshots of the running site, so it looks truly premium:\n" + issues
    try:
        new, packages = fit(p["kind"], *parse(await _write(client, EDIT.format(want=want, same=", same content and subject", stack=_stack(p["kind"]), files=_show(files), guide=style_guide(p.get("style", ""), p.get("want", ""))))))
    except Exception:
        return None
    if not new:
        return None
    await node("project", wait=60, op="write", files=new, packages=packages, **base)
    await asyncio.sleep(1.5)
    if not any(packages.values()) and not await _problems(node, p):
        return {"running": True, "polished": len(new)}
    return {**await _run_and_fix(client, node, p, report), "polished": len(new)}


async def create(client, node, title: str, kind: str, want: str, where: str, replace: bool, report, style: str = "") -> dict:
    kind = kind if kind in KINDS else "react"
    style = style if style in STYLES else pick_style(want, title)
    if not style and kind != "node":
        style = "apexui"  # koi design na bola: apna premium tareeka hi (Vicky: "premium website nahi banti")
    folder = (where.strip().rstrip("/\\") or HOME_FOLDER) + "/" + slug(title)
    p = {"title": title[:80], "kind": kind, "path": folder, "want": want[:2000], "style": style}
    await report(now="Setting up the folders")
    made = await node("project", wait=60, op="create", path=folder, kind=kind, title=title, replace=replace)
    if made.get("error"):
        return made
    await report(now="Writing the code")
    existing = (await node("project", wait=30, op="read", path=folder, kind=kind)).get("files", {})
    try:
        text = await _write(client, WRITE.format(title=title, stack=_stack(kind), existing="\n".join(f"- {k}" for k in sorted(existing)), want=want, guide=style_guide(style, want)))
    except Exception as exc:
        log.warning("project write: %s", type(exc).__name__)
        return {"error": "The code could not be written just now (the AI models did not answer). The empty project is ready; ask them to try again.", "folder": made.get("folder")}
    files, packages = fit(kind, *parse(text))
    wrote = await node("project", wait=60, op="write", path=folder, kind=kind, files=files, packages=packages)
    remember(p)
    ran = await _run_and_fix(client, node, p, report)
    if ran.get("running"):  # chal gayi: ab designer ki nazar se dekh kar ek baar chamkao
        ran = {**ran, **(await _polish(client, node, p, report) or {})}
    main_file = "client/src/App.jsx" if kind == "mern" else ("src/index.js" if kind == "node" else "src/App.jsx")
    await node("project", wait=20, op="open", path=folder, kind=kind, **{"with": "vscode"}, file=main_file)
    if ran.get("running") and kind != "node":
        await node("project", wait=20, op="open", path=folder, kind=kind, **{"with": "browser"})
    return {
        "made": title,
        "design_skill": f"/{style}" if style else "",
        "folder": made.get("folder"),
        "files": len(files),
        "skipped_packages": wrote.get("skipped_packages", []),
        **ran,
        "now": (
            "It is built, running, open in VS Code, and the page is open in their browser. Tell them happily in two lines what you made and where; never read code out."
            if ran.get("running")
            else "It is built and open in VS Code, but it does NOT run yet: tell them honestly, in simple words, what the error is about, and offer to fix it (change_project)."
        ),
    }


async def change(client, node, p: dict, want: str, report, style: str = "") -> dict:
    base = {"path": p["path"], "kind": p["kind"]}
    fresh = style if style in STYLES else pick_style(want)  # naya design skill bola: poora redesign
    style = fresh or p.get("style", "")
    await report(now="Reading the project")
    files = (await node("project", wait=30, op="read", **base)).get("files", {})
    if not files:
        return {"error": "That project folder is empty or gone."}
    await report(now="Writing the change")
    try:
        new, packages = fit(p["kind"], *parse(await _write(client, EDIT.format(want=want if not fresh else f"Redesign the whole site from scratch with the design skill below, keeping its subject and content. {want}", same="" if fresh else " and looking the same", stack=_stack(p["kind"]), files=_show(files), guide=style_guide(style, want)))))
    except Exception as exc:
        log.warning("project edit: %s", type(exc).__name__)
        return {"error": "The change could not be written just now. Ask them to try again in a bit."}
    if not new:
        return {"error": "No change came back. Ask them to say it a bit differently."}
    await node("project", wait=60, op="write", files=new, packages=packages, **base)
    p = {**p, "style": style, "want": (p.get("want", "") + "\n" + want)[-2000:]}
    remember(p)
    ran = None
    if not any(packages.values()):  # naya package nahi: chal raha server khud update karta hai, bas jaanch lo
        await asyncio.sleep(1.5)
        if not await _problems(node, p):
            ran = {"running": True}
    ran = ran or await _run_and_fix(client, node, p, report)
    return {
        "changed": sorted(new),
        **ran,
        "now": "Done and running again; the open page updates by itself. Say so in a few words." if ran.get("running") else "The change is in, but it does not run yet: tell them honestly and offer to fix it.",
    }
