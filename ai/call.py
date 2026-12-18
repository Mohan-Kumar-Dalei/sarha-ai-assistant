"""Voice call: browser ka mic -> Gemini Live -> Sara ki awaaz.

Google ki ek line ~10 minute mein band ho jaati hai, isliye call ke beech mein
chup-chaap nayi line jodi jaati hai (session resumption).
"""

import asyncio
import base64
import contextlib
import json
import logging
import os
import re
import time

import httpx

from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types

import screen
import work
from config import IDLE_HANGUP_SECS, LIVE_MODEL, MAX_CALL_SECS, VOICES
from errors import friendly
from persona import ai_name, mood_for, named, nudge_text, system_prompt
import skills
from tools import ACTIONS, CALL_TOOLS, NON_BLOCKING, REFUSED, SLOW, clean_name, node, run_tool, start_job, wont

log = logging.getLogger("uvicorn.error")
MAX_RETRIES = 3


# Hinglish ke beech kabhi Urdu lipi ke shabd aa jaate hain ("koi اور accha"): Roman mein likho.
URDU = {"اور": "aur", "ہے": "hai", "ہیں": "hain", "میں": "main", "کیا": "kya", "نہیں": "nahi", "کے": "ke", "کی": "ki", "کو": "ko", "سے": "se", "بھی": "bhi", "تو": "toh", "یہ": "yeh", "وہ": "woh"}
URDU_WORD = re.compile("|".join(sorted(URDU, key=len, reverse=True)))


ODIA_URL = f"http://127.0.0.1:{os.environ.get('SARHA_ODIA_PORT', '47324')}"
SENTENCE = re.compile(r"^(.+?[।॥?!.])(\s+|$)", re.S)


# Odia awaaz (MMS) angrezi akshar nahi padhti: "Vicky" jaise shabd chup ho jaate. Mote taur par Odia akshar mein likho.
LAT_C = [("chh", "ଛ"), ("kh", "ଖ"), ("gh", "ଘ"), ("ch", "ଚ"), ("jh", "ଝ"), ("th", "ଥ"), ("dh", "ଧ"), ("ph", "ଫ"), ("bh", "ଭ"), ("sh", "ଶ"),
         ("ck", "କ"), ("k", "କ"), ("c", "କ"), ("q", "କ"), ("g", "ଗ"), ("j", "ଜ"), ("t", "ଟ"), ("d", "ଡ"), ("n", "ନ"), ("p", "ପ"), ("f", "ଫ"),
         ("b", "ବ"), ("m", "ମ"), ("r", "ର"), ("l", "ଲ"), ("v", "ଭ"), ("w", "ୱ"), ("s", "ସ"), ("h", "ହ"), ("z", "ଜ"), ("x", "କ୍ସ"), ("y", "ୟ")]
LAT_V = [("aa", "ା", "ଆ"), ("ee", "ୀ", "ଈ"), ("oo", "ୁ", "ଉ"), ("ai", "ୈ", "ଐ"), ("au", "ୌ", "ଔ"), ("a", "", "ଅ"), ("i", "ି", "ଇ"),
         ("u", "ୁ", "ଉ"), ("e", "େ", "ଏ"), ("o", "ୋ", "ଓ")]


KNOWN = {"sarha": "ସାରହା", "sarah": "ସାରହା", "pc": "ପି ସି", "tv": "ଟି ଭି", "ok": "ଓକେ", "okay": "ଓକେ", "news": "ନ୍ୟୁଜ୍"}


def latin_to_odia(word: str) -> str:
    if word.lower() in KNOWN:
        return KNOWN[word.lower()]
    w, out, after_c, i = word.lower(), "", False, 0
    while i < len(w):
        if w[i] == "y" and after_c and (i + 1 == len(w) or w[i + 1] not in "aeiou"):
            out, after_c, i = out + "ି", False, i + 1  # "Vicky" ka aakhri y = i
            continue
        v = next((x for x in LAT_V if w.startswith(x[0], i)), None)
        if v:
            out += v[1] if after_c else v[2]
            after_c, i = False, i + len(v[0])
            continue
        c = next((x for x in LAT_C if w.startswith(x[0], i)), None)
        if c:
            out += ("୍" if after_c else "") + c[1]
            after_c, i = True, i + len(c[0])
            continue
        i += 1
    return out


_attention_at = -1e9  # aakhri baar kab "baat karo" lock kiya


class OdiaVoice:
    """Odia mein Gemini ki apni awaaz Hindi lehje mein bolti hai. Isliye uski baat ka likha roop (Odia lipi)
    vaakya-vaakya AI4Bharat ki Odia awaaz (tts-test/odia_voice.py, isi PC par) bolti hai; Gemini ki awaaz chhod di jaati hai.
    Wo server na ho ya taiyaar na ho to Gemini ki awaaz hi chalti hai."""

    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.ready = False
        self.buf = ""
        self.turn = 0  # beech mein toka to purane vaakya mat bolo
        self.queue: asyncio.Queue = asyncio.Queue()
        self.http = httpx.AsyncClient(timeout=httpx.Timeout(30, connect=1))
        self.worker: asyncio.Task | None = None
        self.checker: asyncio.Task | None = None

    def start(self):
        if not self.checker:
            self.checker = asyncio.create_task(self._check())
            self.worker = asyncio.create_task(self._speak())

    async def _check(self):
        """Server ko jagao, taiyaar hone tak har kuch second dekho."""
        for i in range(60):
            try:
                if i == 0:
                    await self.http.post(f"{ODIA_URL}/warm")
                health = (await self.http.get(f"{ODIA_URL}/health")).json()
                if health.get("ready"):
                    self.ready = True
                    log.info("call: Odia voice ready")
                    return
                if health.get("error") and not health.get("loading"):
                    log.warning("call: Odia voice failed: %s", health["error"][:120])
                    return
            except httpx.HTTPError:
                if i == 0:
                    log.info("call: no Odia voice server, using Gemini voice")
                    return
            await asyncio.sleep(5)

    def add(self, text: str):
        self.buf += text
        while m := SENTENCE.match(self.buf):
            self._queue(m.group(1))
            self.buf = self.buf[m.end():]

    def end_turn(self):
        self._queue(self.buf)
        self.buf = ""

    def stop(self):
        self.turn += 1
        self.buf = ""

    def _queue(self, text: str):
        text = re.sub(r"[A-Za-z]+", lambda m: latin_to_odia(m.group()), spoken(text)).strip()
        if re.search(r"\w", text):
            self.queue.put_nowait((self.turn, text))

    async def _speak(self):
        while True:
            turn, text = await self.queue.get()
            if turn != self.turn:
                continue
            try:
                res = await self.http.post(f"{ODIA_URL}/speak", json={"text": text})
            except httpx.HTTPError as exc:
                log.warning("call: Odia voice: %s", type(exc).__name__)
                continue
            if res.status_code != 200 or turn != self.turn:
                continue
            pcm = res.content
            for i in range(0, len(pcm), 9600):  # 0.2 s ke tukde, Gemini ki awaaz jaise
                if turn != self.turn:
                    break
                try:
                    await self.ws.send_bytes(pcm[i : i + 9600])
                except Exception:
                    return

    async def close(self):
        for t in (self.worker, self.checker):
            if t:
                t.cancel()
        await self.http.aclose()


# Sara ke andar ke kaam (show_weather, switch_mode, default_api.x) kabhi likhit roop mein aa jaate hain.
TOOL_WORD = re.compile(r"\b(?:default_api\.)?[a-z]+(?:_[a-z]+)+\b\s*(?:\([^)]*\)?)?")


def spoken(text: str) -> str:
    """Likhit roop mein kabhi-kabhi "(sobbing)" jaisa aata hai; wo dikhana nahi hai."""
    if re.search(r"[a-z]", text, re.I) and re.search(r"[\u0600-\u06ff]", text):
        text = URDU_WORD.sub(lambda m: f" {URDU[m.group(0)]} ", text)
    text = TOOL_WORD.sub(" ", text)  # "switch_mode(" jaisa: andar ke kaam ka naam, bolne ki baat nahi
    text = re.sub(r"\*?[(\[][^)\]]*[)\]]\*?|\*[^*]*\*", " ", text)
    text = re.sub(r"\*?[(\[][^)\]]*$|\*[^*]*$", "", text)  # abhi poora nahi aaya
    return once(re.sub(r"\s+([,.!?…])", r"\1", " ".join(text.split())))


def once(text: str) -> str:
    """Likhit roop mein kabhi tukde do baar aa jaate hain ("Main khol rahi hoon. Main khol rahi hoon."): ek baar rakho.
    Do-do shabd ("jaldi jaldi", "kya kya") Hindi mein theek hain, isliye teen ya zyada shabdon ka hi dohraav hatta hai."""
    words = text.split()
    key = [re.sub(r"[^\w]+", "", w.lower()) for w in words]
    i = 0
    while i < len(words):
        cut = 0
        for n in range(min(12, (len(words) - i) // 2), 2, -1):
            if key[i : i + n] == key[i + n : i + 2 * n] and all(key[i : i + n]):
                cut = n
                break
        if cut:
            del words[i + cut : i + 2 * cut]
            del key[i + cut : i + 2 * cut]
        else:
            i += 1
    return " ".join(words)


def glue(have: str, more: str) -> str:
    """Likhit roop ke tukdon mein kabhi beech ki jagah gaayab hoti hai ("MaineDesktop"): naya shabd bade akshar se ho to jagah do."""
    if have and more and have[-1].isalpha() and more[0].isupper() and have[-1].islower():
        return have + " " + more
    return have + more




# Gaana/TV chalte waqt Sara sirf naam sunkar jawab deti hai. Gemini naam ko kai tarah likhta hai.
# "sara"/"सारा" ka matlab "poora" bhi hai (gaano mein bahut), isliye wo sirf pukaarne ki jagah par gine jaate hain.
_END = r"(?=[\s,!?.।]|$)"
_STRONG = re.compile(r"\b(sarha|sarah|sarrah|sahra)\b|(सरहा|सार्हा|सराह|सरहाँ)" + _END, re.I)
_WEAK = r"(sara|saara|sarha|सारा|सरा)"
_CALL = re.compile(
    rf"(?:^|[.!?।]\s*){_WEAK}{_END}"  # baat naam se shuru
    rf"|{_WEAK}\s*[,?!]"  # "Sara, ..."
    rf"|\b(hey|hi|hello|ok|okay|suno|arre|are|oye)\s+{_WEAK}{_END}|(अरे|सुनो|हे|ओ|हाय|ओके)\s+{_WEAK}{_END}",
    re.I,
)


# Gaane ke beech Vicky ka hukm (bina naam): "zara skip karo", "subtitle band kar sakte ho?", "volume kam karo"...
_ASKS = re.compile(
    r"\b(skip|next|previous|pause|resume|stop|play|volume|mute|unmute|subtitles?|captions?|full ?screen|replay|rewind|forward|"
    r"karo|kar ?do|kariye|kijiye|karna|kar sakte|kar sakti|kar doge|kar dogi|band|chalao|chala do|lagao|laga do|bajao|baja do|roko|rok do|"
    r"hatao|hata do|badlo|badal do|agla|agli|pichla|pichhla|dobara|phir se|tez|dheere|dheema|awaaz|aawaz|"
    r"search|dhoondho|dikhao|kholo|khol do|batao|bataiye|please|plz)\b"
    r"|(करो|कर दो|कीजिए|कर सकते|कर सकती|बंद|चलाओ|लगाओ|बजाओ|रोको|हटाओ|बदलो|अगला|पिछला|दोबारा|तेज़|धीरे|आवाज़|आवाज|दिखाओ|खोलो|बताओ|सबटाइटल|स्किप|वॉल्यूम)",
    re.I,
)
NEAR_SECS = 8  # mic ke paas ki awaaz ke itne second baad tak uski likhai aa sakti hai


def asks(text: str) -> bool:
    """Ye baat kisi kaam ki farmaish lagti hai (gaane ke bol nahi)?"""
    return bool(_ASKS.search(text))


# User ne AI ko apna naam diya ho (Settings): us naam ke roop, har lipi mein ("Jarvis", "जार्विस", "ଜାର୍ଭିସ"...)
_forms: dict[str, list[str]] = {}
_custom = {"name": "", "re": None}
_FORMS_FILE = os.path.join(os.getenv("SARHA_DATA") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".data"), "ai-name-forms.json")


def _custom_call():
    n = ai_name()
    if n == "Sara":
        return None
    if _custom["name"] != n or _custom.get("forms") != len(_forms.get(n, [])):
        words = sorted({n, *_forms.get(n, [])}, key=len, reverse=True)
        weak = "(" + "|".join(re.escape(w) for w in words if w.strip()) + ")"
        _custom.update(name=n, forms=len(_forms.get(n, [])), re=re.compile(
            rf"(?:^|[.!?।]\s*){weak}{_END}|{weak}\s*[,?!]|{weak}[.!?।]?\s*$"
            rf"|\b(hey|hi|hello|ok|okay|suno|arre|are|oye)\s+{weak}{_END}|(अरे|सुनो|हे|ओ|हाय|ओके)\s+{weak}{_END}",
            re.I,
        ))
    return _custom["re"]


async def learn_name_forms(client) -> None:
    """Naye naam ke roop ek baar Gemini se poochh kar yaad rakho (bolne par likhai alag-alag lipi mein aati hai)."""
    n = ai_name()
    if n == "Sara" or n in _forms:
        return
    try:
        with open(_FORMS_FILE, encoding="utf-8") as f:
            saved = json.load(f)
        if isinstance(saved.get(n), list):
            _forms[n] = [str(x)[:40] for x in saved[n]][:16]
            return
    except Exception:
        saved = {}
    try:
        prompt = (f"An AI assistant is named {n!r}. Speech-to-text may write this name in different ways. List up to 12 ways it is likely written: "
                  "in Devanagari (Hindi), Odia, Bengali, Tamil, Telugu and Gurmukhi script, and common English misspellings. "
                  "Only the name itself, no other words. Answer as a JSON array of strings.")
        got = await asyncio.wait_for(client.aio.models.generate_content(
            model="gemini-3.5-flash-lite", contents=prompt, config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0)), 20)
        forms = [str(x).strip()[:40] for x in json.loads(got.text or "[]") if str(x).strip() and len(str(x).strip()) >= 2][:16]
        _forms[n] = forms
        saved[n] = forms
        with open(_FORMS_FILE, "w", encoding="utf-8") as f:
            json.dump(saved, f, ensure_ascii=False)
        log.info("call: learned %d ways to write the assistant's name", len(forms))
    except Exception as exc:
        _forms.setdefault(n, [])
        log.warning("call: name forms: %s", type(exc).__name__)


def called(text: str) -> bool:
    """User ne Sara (ya user ka diya hua naam) ko pukaara?"""
    text = text.strip()
    custom = _custom_call()
    return bool(_STRONG.search(text) or _CALL.search(text) or (custom and custom.search(text)))


SLEEP_NOTE = (  # noqa: E501
    "RIGHT NOW: {name} closed your window, so you are resting in the background, like taking a nap. Stay silent. "
    "When {name} calls your name, answer like a real person gently woken up: a soft, sleepy first word, then you are fully awake, warm and ready to help. "
    "Do not describe sounds; just sound a little sleepy for a moment."
)
OPEN_AFTER = 20  # naam ke baad itne second tak baat bina naam ke bhi chale


# Kabhi model andar ki soch bol deta hai ("Based on the developer instructions, ... I will not pretend ...").
META = re.compile(
    r"\b(developer|system)\s+(instruction|prompt|message|note|rule)s?\b"
    r"|\bbased on the (instruction|note|rule|developer|system)"
    r"|\b(this|the|a) note (says|tells|only|asks)|\bnote only (you|i) can hear\b|\bnot \w+ speaking\b"
    r"|\bI (will|should|must|won't|will not|need to) (not )?(pretend|stay silent|answer the note)\b"
    r"|\bfollow(ing)? the (instruction|note|rule|guideline)s?\b"
    r"|\bno new (picture|image|frame|photo)\b|\bthe (user|prompt|instructions?) (says?|asks?|wants?)\b",
    re.I,
)


def inner_thought(text: str) -> bool:
    """Ye Sara ki baat nahi, model ki andar ki soch hai?"""
    return bool(META.search(text))


def _pairs(text: str) -> list[tuple[str, str]]:
    words = re.findall(r"\w+", text.lower())
    return list(zip(words, words[1:]))


def echo_of(text: str, said: str) -> bool:
    """Mic ne Sara ki hi baat wapas suni? (user ki line ke zyaadatar shabd-jode abhi-abhi Sara ne bole)"""
    mine = _pairs(text)
    if len(mine) < 3 or not said:
        return False
    hers = set(_pairs(said))
    return sum(p in hers for p in mine) / len(mine) >= 0.6


def same(a: str, b: str) -> bool:
    """Do line ek jaisi? (thoda farak chalega)"""
    plain = lambda s: re.sub(r"[^\w]+", " ", s.lower()).strip()
    a, b = plain(a), plain(b)
    if not a or not b:
        return False
    if a == b or (len(a) > 12 and (a in b or b in a)):
        return True
    x, y = set(a.split()), set(b.split())
    return len(x & y) / max(len(x | y), 1) > 0.8


class Call:
    def __init__(self, ws: WebSocket, client):
        self.ws = ws
        self.client = client
        self.inbox: asyncio.Queue[dict] = asyncio.Queue(maxsize=500)
        self.name = "Boss"
        self.mind: dict = {}  # mood, because, language, gap
        self.memories: list[str] = []
        self.sees_at = -1e9  # camera ki aakhri tasveer kab aayi
        self.ask_first = False  # PC par kuch bhejne/likhne se pehle poochna (Settings)
        self.labels: list[str] = []  # abhi chal rahe kaam
        self.working = 0  # peeche chal rahe bade kaam
        self.over = False
        self.voice = VOICES[0]
        self.history: list[dict] = []
        self.handle: str | None = None
        self.lines: list[dict] = []  # is baari ki baatein, tarteeb se
        self.last_active = time.monotonic()
        self.speaking = False
        self.retries = 0
        self.media = False  # app mein gaana/TV baj raha hai
        self.asleep = False  # khidki band: Sara peeche aaram kar rahi, naam sunkar jaagti hai
        self.open_until = 0.0  # tab tak user se baat chal rahi hai (naam bola tha)
        self.named = False  # is baari user ne naam liya?
        self.near_at = 0.0  # browser ne kab bataya ki mic ke paas koi bol raha hai (gaane se alag, tez awaaz)
        self.muted_turn = False  # is baari ka jawab gaane ke bol par tha: chhod do
        self.cut_turn = False  # is baari model andar ki soch bolne laga: baaki awaaz/likhai rok do
        self.voiced: list[tuple[float, str]] = []  # Sara ne abhi kya bola (goonj pehchaanne ke liye)
        self.prompted = False  # hum ne khud bulwaya (reminder, kaam ka nateeja): gaane mein bhi bole
        self.odia = OdiaVoice(ws)  # Odia mein asli Odia awaaz
        self.singing = False  # Sara ka gaana baj raha hai
        self.song = 0  # naya gaana ya beech mein roka: purana band

    async def send(self, **data):
        await self.ws.send_text(json.dumps(data, ensure_ascii=False))

    def heard(self, role: str, text: str):
        if self.lines and self.lines[-1]["role"] == role:
            self.lines[-1]["text"] = glue(self.lines[-1]["text"], text)
        else:
            self.lines.append({"role": role, "text": text})

    async def flush(self):
        lines = []
        for x in self.lines:
            t = spoken(x["text"]) if x["role"] == "sarha" else x["text"].strip()
            if not t:
                continue
            if x.get("echo"):
                log.info("call: own echo not saved (%r)", t[-50:])
                continue
            if x["role"] == "sarha":
                if same(t, getattr(self, "said", "")):  # tool ke baad wahi baat dobara: chat mein ek hi baar
                    continue
                self.said = t
            else:
                self.said = ""
            lines.append({"role": x["role"], "text": t})
        self.lines = []
        if lines:
            await self.send(type="turn", lines=lines)

    def config(self) -> types.LiveConnectConfig:
        return types.LiveConnectConfig(
            response_modalities=["AUDIO"],
            system_instruction=system_prompt(self.name, voice=True, history=self.history, memories=self.memories, **self.mind) + skills.known_line()
            + ("\n\n" + SLEEP_NOTE.format(name=self.name) if self.asleep else ""),
            tools=CALL_TOOLS,
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=self.voice)),
                # Odia ke liye bata do: varna lipi aur uchcharan beech mein bhatak jaate hain.
                **({"language_code": "or-IN"} if self.language().lower() in ("odia", "oriya") else {}),
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            realtime_input_config=types.RealtimeInputConfig(
                automatic_activity_detection=types.AutomaticActivityDetection(silence_duration_ms=600),
                # Bolne se pehle ki tasveerein bhi gine, warna "dikh nahi raha" kehti hai.
                turn_coverage=types.TurnCoverage.TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO,
            ),
            session_resumption=types.SessionResumptionConfig(handle=self.handle),
            context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()),
        )

    # ── Browser se ─────────────────────────────────────────────────────

    async def read_browser(self):
        """Tab khatam hota hai jab user call kaate."""
        while True:
            msg = await self.ws.receive()
            if msg["type"] == "websocket.disconnect":
                return
            if data := msg.get("bytes"):
                if self.singing:  # gaana baj raha hai: mic band (speaker ka gaana wapas na jaaye)
                    data = bytes(len(data))
                self.put(audio=types.Blob(data=data, mime_type="audio/pcm;rate=16000"))
            elif msg.get("text"):
                event = json.loads(msg["text"])
                if event.get("type") == "end":
                    return
                if event.get("type") == "faces":
                    wait = getattr(self, "face_wait", None)
                    if wait and wait[0] == event.get("id") and not wait[1].done():
                        wait[1].set_result(event)
                    continue
                if event.get("type") == "near":  # gaane ke beech mic ke paas asli awaaz: Vicky bol raha hai
                    self.near_at = time.monotonic()
                    continue
                if event.get("type") == "media":
                    self.media = bool(event.get("playing"))
                    sleeping = bool(event.get("asleep"))
                    self.asleep = sleeping
                    log.info("call: media %s%s", "playing" if self.media else "stopped", ", resting" if self.asleep else "")
                    continue
                if event.get("type") == "frame":  # camera ya screen
                    if event.get("from") == "camera":
                        self.sees_at = time.monotonic()
                    self.put(video=types.Blob(data=base64.b64decode(event["jpeg"]), mime_type="image/jpeg"))
                elif event.get("type") == "nudge":
                    if skills.current is not None:  # Vicky kaam sikha raha hai: beech mein khud se baat ya lock nahi
                        continue
                    sees = time.monotonic() - self.sees_at < 6
                    # Professional assistant camera par kam bole: 10 minute mein ek baar se zyada nahi
                    if event.get("kind") == "saw" and self.mind.get("persona", "assistant") != "girlfriend":
                        if time.monotonic() - getattr(self, "saw_at", -1e9) < 600:
                            continue
                        self.saw_at = time.monotonic()
                    if not (text := nudge_text(event.get("kind"), self.name, str(event.get("detail") or "")[:300], sees, self.mind.get("mood") in ("angry", "crying"), self.mind.get("persona", "assistant"))):
                        continue
                    if event.get("kind") == "lock":  # busy Vicky: baat karwane ke liye PC lock, 2 ghante mein ek baar
                        global _attention_at
                        if self.asleep or self.media or self.mind.get("mood") in ("angry", "crying") or time.monotonic() - _attention_at < 7200:
                            continue
                        _attention_at = time.monotonic()
                        start_job(self.attention_lock())
                    self.last_active = time.monotonic()
                    self.put(text=text)

    async def attention_lock(self):
        """Sara ne kaha ki lock kar rahi hai: bolne ka waqt do, phir lock. Beech mein Vicky bol pade to nahi."""
        heard = sum(x["role"] == "user" for x in self.lines)
        await asyncio.sleep(9)
        if self.over or sum(x["role"] == "user" for x in self.lines) != heard:
            return
        with contextlib.suppress(Exception):
            got = await node("hand", wait=20, act="power", key="lock", why="attention", ask=False)
            log.info("call: attention lock %s", "skipped (PC idle)" if got.get("skipped") else "done" if got.get("done") else got)

    def put(self, **item):
        if "text" in item:
            self.prompted = True
        if self.inbox.full():
            self.inbox.get_nowait()  # purani awaaz chhodo, der mat badhao
        self.inbox.put_nowait(item)

    # ── Gemini se ──────────────────────────────────────────────────────

    async def send_inbox(self, session):
        while True:
            await session.send_realtime_input(**await self.inbox.get())

    async def receive(self, session):
        """Wapas aata hai jab nayi line jodni ho."""
        leaving = False
        while True:
            got = False
            async for msg in session.receive():
                got = True
                await self.on_message(session, msg)
                leaving = leaving or bool(msg.go_away)
                if leaving and not self.speaking:
                    return
            if not got:
                return

    async def on_message(self, session, msg):
        if (up := msg.session_resumption_update) and up.resumable and up.new_handle:
            self.handle = up.new_handle
        if msg.tool_call:
            # Alag chalta hai: kaam ke beech bhi uski awaaz aati rahe.
            asyncio.create_task(self.on_tool(session, msg.tool_call.function_calls or []))
        sc = msg.server_content
        if not sc:
            return
        if sc.input_transcription and sc.input_transcription.text:
            self.last_active = time.monotonic()
            self.heard("user", sc.input_transcription.text)
            skills.heard(sc.input_transcription.text)  # seekhte waqt Vicky ka samjhana
            if not self.named and called(self.lines[-1]["text"]):
                self.named = True
                if self.media or self.asleep:
                    await self.send(type="named")  # gaana dheema, khidki wapas
            elif (
                not self.named and self.media and not self.asleep
                and time.monotonic() - self.near_at < NEAR_SECS and asks(self.lines[-1]["text"])
            ):
                # Naam nahi liya, par mic ke paas se saaf farmaish aayi ("zara skip karo"): ye Vicky hai, gaana nahi
                self.named = True
                await self.send(type="named")
                log.info("call: asked during media without name, listening (%r)", self.lines[-1]["text"][-50:])
            self.lines[-1]["echo"] = self.echo(self.lines[-1]["text"])  # usi waqt tak ki Sara ki baaton se
            if self.lines[-1]["echo"]:
                pass  # Sara ki apni goonj: na caption, na hukm
            elif self.listening():
                if screen.halt_if_told(self.lines[-1]["text"]):
                    log.info("call: told to stop, PC work stopped")
                await self.send(type="caption", role="user", text=self.lines[-1]["text"])
        odia = self.odia_on()
        if sc.interrupted:
            self.speaking = False
            if not self.singing:  # mic band hai: gaane ke beech ka interrupt galat hai
                self.song += 1
            self.odia.stop()
            await self.send(type="interrupted")
        else:
            if sc.model_turn and not self.muted_turn and self.lines and self.lines[-1]["role"] == "user" and self.lines[-1].get("echo"):
                self.muted_turn = True  # apni hi goonj ka jawab mat do
                log.info("call: own echo heard, reply dropped (%r)", self.lines[-1]["text"][-50:])
            if sc.model_turn and not self.listening() and not self.muted_turn:
                self.muted_turn = True  # gaane ke bol par jawab: na bolo, na likho
                log.info("call: not called by name, reply dropped (heard %r)", (self.lines[-1]["text"] if self.lines and self.lines[-1]["role"] == "user" else "")[-40:])
            for part in (sc.model_turn.parts if sc.model_turn else None) or []:
                if self.muted_turn or self.cut_turn:
                    break
                if part.inline_data and part.inline_data.data:
                    self.speaking = True
                    self.retries = 0
                    self.last_active = time.monotonic()
                    if not odia and not self.singing:  # Odia mein awaaz OdiaVoice deti hai; gaane ke beech normal aawaz chup
                        await self.ws.send_bytes(part.inline_data.data)
        if sc.output_transcription and sc.output_transcription.text and not self.muted_turn and not self.cut_turn:
            self.heard("sarha", sc.output_transcription.text)
            if inner_thought(self.lines[-1]["text"]):
                await self.cut_inner_thought()
                return
            self.voiced.append((time.monotonic(), sc.output_transcription.text))
            if odia:
                self.odia.add(sc.output_transcription.text)
            await self.send(type="caption", role="sarha", text=spoken(self.lines[-1]["text"]))
        if sc.turn_complete:
            self.speaking = False
            if odia:
                self.odia.end_turn()
            if self.muted_turn:  # gaane ke bol chat mein na jaayein
                self.lines = [x for x in self.lines if x["role"] != "user"]
            elif (self.media or self.asleep) and self.named:
                self.open_until = time.monotonic() + OPEN_AFTER
            self.named = False
            self.muted_turn = False
            self.cut_turn = False
            self.prompted = False
            await self.flush()

    async def cut_inner_thought(self):
        """Model 'developer instructions...' jaisi andar ki baat bolne laga: awaaz turant band, line na dikhe na save ho."""
        said = self.lines.pop()["text"] if self.lines and self.lines[-1]["role"] == "sarha" else ""
        log.info("call: inner thought cut (%r)", said[:80])
        self.cut_turn = True
        self.speaking = False
        self.odia.stop()
        await self.send(type="interrupted")
        if any(x["role"] == "user" for x in self.lines):  # Vicky ko jawab dena tha: dobara, sirf unse baat
            self.put(text=f"(Not {self.name} speaking. Answer {self.name} again now, in the language you two speak, saying only what you would say to them. "
                     "Never say notes, rules, instructions or your reasoning out loud.)")

    def echo(self, text: str) -> bool:
        cutoff = time.monotonic() - 30
        self.voiced = [v for v in self.voiced if v[0] > cutoff]
        return echo_of(text, " ".join(t for _, t in self.voiced))

    def listening(self) -> bool:
        """Gaana nahi baj raha, ya user ne naam liya, ya abhi unse baat chal rahi hai."""
        return not (self.media or self.asleep) or self.named or self.prompted or time.monotonic() < self.open_until

    def spoke_now(self) -> bool:
        """User ki aakhri baat ke baad Sara kuch bol chuki hai?"""
        for x in reversed(self.lines):
            if x["role"] == "user":
                return False
            if spoken(x["text"]).strip():
                return True
        return bool(getattr(self, "said", "")) and not any(x["role"] == "user" for x in self.lines)

    async def on_tool(self, session, calls):
        try:
            await self._on_tool(session, calls)
        except Exception as exc:
            log.warning("call tool reply: %s %s", type(exc).__name__, exc)

    async def _on_tool(self, session, calls):
        replies = []
        for call in calls:
            if not self.listening():  # gaane ke bol par hukm: Vicky ne nahi kaha
                log.info("call tool %s from song words: ignored", call.name)
                replies.append(types.FunctionResponse(id=call.id, name=call.name, response={"error": "That was the song or video playing, not Vicky. Ignore it and say nothing."}, scheduling=types.FunctionResponseScheduling.SILENT))
                continue
            spoke = self.spoke_now()
            # Bina user ke kuch naya bole wahi hukm dobara aaye (model kabhi dohra deta hai): dobara mat karo.
            heard = sum(x["role"] == "user" for x in self.lines)  # user ne beech mein kuch bola to ye naya hukm hai
            key = (call.name, json.dumps(call.args or {}, sort_keys=True), heard)
            seen = getattr(self, "recent_tools", {})
            self.recent_tools = {k: t for k, t in seen.items() if time.monotonic() - t < 8}
            if call.name in ACTIONS and key in self.recent_tools:
                log.info("call tool %s again within 8s: skipped", call.name)
                replies.append(types.FunctionResponse(id=call.id, name=call.name, response={"done": True, "now": "Already done. Say nothing."}, scheduling=types.FunctionResponseScheduling.SILENT))
                continue
            self.recent_tools[key] = time.monotonic()
            if wont(self.mind.get("mood"), call.name, " ".join(x["text"] for x in self.lines if x["role"] == "user")):
                answer = REFUSED
            elif call.name == "who_is_here":
                answer = await self.who_is_here()
            elif call.name == "sing":
                start_job(self.sing(call.args or {}))
                answer = {"started": True, "now": "Your song is being made ready in your singing voice and starts playing in a few seconds. "
                          "If you already said something, say NOTHING now. Otherwise only one or two words like 'suno...'. Then stay completely silent: do not sing or say the words yourself."}
            elif call.name in SLOW and not (call.name == "files" and not (call.args or {}).get("make")):
                start_job(self.slow(call))
                answer = {"started": True, "now": "If you already said you are on it, say NOTHING more now. Otherwise at most four words. The result comes to you by itself; do not guess it and do not repeat yourself."}
            else:
                news, answer = await run_tool(self.client(), call.name, call.args, self.language())
                if pic := answer.pop("picture", None):  # look_at_screen: screen ki tasveer seedhe model ko
                    with contextlib.suppress(Exception):
                        await session.send_realtime_input(video=types.Blob(data=base64.b64decode(pic), mime_type="image/jpeg"))
                if call.name in ACTIONS and (answer.get("done") or answer.get("opened")) and "now" not in answer:
                    answer["now"] = "Done. If you already told them you are doing it, say NOTHING now: do not repeat yourself. Otherwise two or three words."
                if call.name == "recall":
                    answer["now"] = "Answer them. Do not repeat what you just said while looking."
                if news:
                    self.name = news.get("name", self.name)
                    await self.send(**news)
            reply = types.FunctionResponse(id=call.id, name=call.name, response=answer)
            if call.name in NON_BLOCKING:
                ok = answer.get("started") or answer.get("done") or answer.get("opened") or answer.get("playing")
                # Pehle hi bol chuki aur kaam ho gaya: jawab chup-chaap, warna wahi baat dobara bolti hai.
                quiet = ok and spoke and not answer.get("error") and answer is not REFUSED
                reply.scheduling = types.FunctionResponseScheduling.SILENT if quiet else types.FunctionResponseScheduling.WHEN_IDLE
                log.info("call tool %s reply %s", call.name, "silent" if quiet else "when idle")
            replies.append(reply)
        if any(r.scheduling != types.FunctionResponseScheduling.SILENT for r in replies):
            self.prompted = True
        await session.send_tool_response(function_responses=replies)

    async def sing(self, args: dict):
        """Gaane ke bol Sara ki gaane wali aawaz mein: banate-banate browser ko (0.2 s ke tukde), mic band rehta hai."""
        self.song += 1
        turn = self.song
        # Hinglish mein kabhi Urdu lipi ke shabd aa jaate hain ("ہاتھ"): Roman mein, har line alag rahe
        lyrics = "\n".join(spoken(line) for line in str(args.get("lyrics") or "")[:900].splitlines() if line.strip())
        start = time.monotonic()
        played = 0.0
        buf = b""
        try:
            async for pcm in work.sing_stream(self.client(), lyrics, str(args.get("feel") or ""), self.language()):
                if turn != self.song or self.over:
                    break
                if not played and not buf:
                    log.info("call: singing starts after %.1f s", time.monotonic() - start)
                    self.singing = True  # gaana shuru: ab se Sara ki normal aawaz aur mic dono chup (pehle nahi: intezaar mein mic band na rahe)
                    start = time.monotonic()
                buf += pcm
                while len(buf) >= 9600:
                    await self.ws.send_bytes(buf[:9600])
                    buf = buf[9600:]
                    played += 0.2
                    ahead = played - (time.monotonic() - start)
                    if ahead > 1.0:  # bajne se ek second aage: rokna ho to turant ruke
                        await asyncio.sleep(ahead - 1.0)
                    if turn != self.song or self.over:
                        break
            if buf and turn == self.song and not self.over:
                await self.ws.send_bytes(buf)
                played += len(buf) / 48000
            log.info("call: sang %.1f s", played)
            if turn == self.song:
                await asyncio.sleep(max(0.0, played - (time.monotonic() - start)) + 0.6)  # aakhri sur aur goonj khatam hone do
        except Exception as exc:
            log.warning("call: song failed: %s", str(exc)[:160])
            if not played and not self.over and turn == self.song:
                self.put(text=f"(Not {self.name} speaking: your singing voice could not be made just now. Say so in a few words, then sing the same lines yourself in your own voice, with melody.)")
        finally:
            if turn == self.song:
                self.singing = False
            self.last_active = time.monotonic()

    async def who_is_here(self) -> dict:
        """Browser se poochho: camera mein kaun hai (saved chehron se pehchaan). 8 second mein jawab nahi to pata nahi."""
        self.face_asks = getattr(self, "face_asks", 0) + 1
        ask = self.face_asks
        self.face_wait = (ask, asyncio.get_running_loop().create_future())
        await self.send(type="faces?", id=ask)
        try:
            got = await asyncio.wait_for(self.face_wait[1], 8)
        except Exception:
            return {"seen": False, "now": "You could not look just now (the camera did not answer). Say so; do not guess who it is."}
        log.info("call: who_is_here -> %s", {k: got.get(k) for k in ("camera", "known", "strangers", "unclear")})
        if not got.get("camera"):
            return {"seen": False, "now": "Their camera is off, so you cannot see their face. Say so and ask them to turn the camera on if they want you to check."}
        known, strangers = got.get("known") or [], int(got.get("strangers") or 0)
        if got.get("unclear") or (not known and not strangers):
            return {"seen": True, "now": "The face is not clear enough to tell (too far, turned away or dark). Say so and ask them to look at the camera; do not guess."}
        if known:
            return {"seen": True, "faces": known, "strangers": strangers,
                    "now": f"The camera shows {', '.join(known)}" + (f" and {strangers} person you do not know" if strangers else "") +
                           ". Trust this over what they said: if they claimed to be someone else, playfully tell them you can see it is really them."}
        return {"seen": True, "faces": [], "strangers": strangers,
                "now": f"The face in front of the camera is NOT any face you have saved ({', '.join(got.get('saved') or []) or 'none saved'}). "
                       "If they claimed to be a saved person, gently say the face does not match."}

    async def stop_song(self, why: str):
        log.info("call: song stopped (%s)", why)
        self.song += 1
        self.singing = False
        with contextlib.suppress(Exception):
            await self.send(type="interrupted")  # browser mein bacha hua gaana turant band

    def language(self) -> str:
        return self.mind.get("language") or "Hinglish"

    def odia_on(self) -> bool:
        """Odia chal rahi hai aur asli Odia awaaz taiyaar hai.
        Vicky ko Google (Gemini) ki awaaz pasand hai (2026-12-12), isliye ye sirf SARHA_ODIA_VOICE=1 par."""
        if not os.environ.get("SARHA_ODIA_VOICE") or self.language().lower() not in ("odia", "oriya"):
            return False
        self.odia.start()
        return self.odia.ready

    async def ask_ok(self, what: str):
        """PC par kaam karte hue "Allow" chahiye."""
        self.last_active = time.monotonic()
        if not self.over:
            self.put(text=nudge_text("ask", self.name, what))

    async def slow(self, call):
        """Bada kaam peeche chalta hai; khatam hone par Sara khud bataati hai."""
        self.working += 1
        self.labels.append(SLOW[call.name])
        try:
            await self.show_work()
            _, answer = await run_tool(self.client(), call.name, call.args, self.language(), self.name, self.ask_ok, self.ask_first)
        finally:
            self.working -= 1
            self.labels.remove(SLOW[call.name])
            self.last_active = time.monotonic()
        if answer.get("replaced"):  # naye hukm ne jagah le li: purane ke baare mein kuch nahi bolna
            return
        if self.over:
            if call.name in ("use_computer", "browse", "do_skill") and answer.get("result"):
                await node("card", text=answer["result"])
            return
        self.put(text=nudge_text("work", self.name, json.dumps(answer, ensure_ascii=False)))
        await self.show_work()

    async def show_work(self):
        await self.send(type="work", label=", ".join(dict.fromkeys(self.labels)))

    async def talk(self):
        while True:
            try:
                async with self.client().aio.live.connect(model=LIVE_MODEL, config=self.config()) as session:
                    await self.send(type="ready")
                    await first_done(self.send_inbox(session), self.receive(session))
            except (WebSocketDisconnect, RuntimeError):
                raise
            except Exception as exc:
                self.retries += 1
                log.warning("call line: %s %s (koshish %s)", type(exc).__name__, getattr(exc, "code", ""), self.retries)
                if self.retries > MAX_RETRIES:
                    raise
                await asyncio.sleep(0.4 * self.retries)
            self.speaking = False
            await self.send(type="reconnecting")

    async def watch_clock(self) -> str:
        start = time.monotonic()
        while True:
            await asyncio.sleep(2)
            now = time.monotonic()
            if not self.working and now - self.last_active > IDLE_HANGUP_SECS:
                return "idle"
            if now - start > MAX_CALL_SECS:
                return "long"


async def first_done(*coros):
    """Jo pehle khatam ho uska natija; baaki band."""
    tasks = [asyncio.create_task(c) for c in coros]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        return next(iter(done)).result()
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def run_call(ws: WebSocket, client):
    call = Call(ws, client)
    try:
        start = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
        call.name = clean_name(start.get("userName")) or "Boss"
        asyncio.create_task(learn_name_forms(client))  # user ka diya naam: uske roop, pukaar pehchaanne ke liye
        call.history = start.get("history") or []
        call.mind = {k: str(start[k]) for k in ("mood", "because", "language", "gap") if start.get(k)}
        call.mind["heat"] = int(start.get("heat") or 0)
        call.ask_first = start.get("askFirst") is True
        call.memories = [str(m) for m in start.get("memories") or []]
        call.mind["languageAsked"] = bool(start.get("languageAsked"))
        call.asleep = bool(start.get("asleep"))
        call.mind["persona"] = "girlfriend" if start.get("persona") == "girlfriend" else "assistant"
        call.mind["mood"] = mood_for(call.mind["persona"], call.mind.get("mood", "calm"))
        if call.mind["persona"] != "girlfriend":
            call.mind["heat"] = 0
        if start.get("voice") in VOICES:
            call.voice = start["voice"]
        reason = await first_done(call.read_browser(), call.talk(), call.watch_clock())
        await call.flush()
        await call.send(type="ended", reason=reason or "user")
    except WebSocketDisconnect:
        return
    except Exception as exc:
        log.error("call: %s %s", type(exc).__name__, getattr(exc, "code", ""))
        try:
            await call.flush()
            await call.send(type="error", message=friendly(exc))
        except Exception:
            return
    finally:
        call.over = True
        await call.odia.close()
    try:
        await ws.close()
    except RuntimeError:
        pass
