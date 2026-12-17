"""Settings aur API key. Key kabhi log ya browser tak nahi jaati."""

import os
import re
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

# Pehla model fail ho (Google busy) to agla try hota hai.
CHAT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
# Code aur research: OpenRouter ke free models, upar wala pehle.
RESEARCH_MODELS = ["nvidia/nemotron-3.5-lightning:free", "google/gemma-4-31b-it:free"]
CODE_MODELS = ["nvidia/nemotron-3-ultra-550b-a55b:free", "recursive/flint-v1.1:free"]
LIVE_MODEL = "gemini-4-live"
# Pehli awaaz default hai. client/src/voices.js aur client/public/voices mein inke namoone hain.
VOICES = ["hi-in-podcaster-9", "en-in-podcaster-6", "en-in-csagent-8", "en-in-commercial-5"]

IDLE_HANGUP_SECS = 90  # browser khud 30 second mein line chhodta hai; ye sirf suraksha ke liye
MAX_CALL_SECS = 60 * 60


class MissingKey(RuntimeError):
    pass


def _key(env: str, pattern: str) -> str:
    if key := os.getenv(env, "").strip():
        return key
    path = os.getenv("SARHA_KEYS_FILE", "").strip()
    if path and Path(path).is_file():
        text = Path(path).read_text(encoding="utf-8-sig", errors="ignore")
        if found := re.search(pattern, text, re.I):
            return found.group(1)
    raise MissingKey(f"{env} nahi mili")


def gemini_key() -> str:
    return _key("GEMINI_API_KEY", r"gemini[^\n]*?[-:=]\s*([\w.\-]{30,})")


def openrouter_key() -> str:
    return _key("OPENROUTER_API_KEY", r"openrouter[^\n]*?(sk-or-[\w\-]{20,})")


def pinecone_key() -> str:
    return _key("PINECONE_API_KEY", r"pinecone[^\n]*?(pcsk_[\w\-]{20,})")


def gmail() -> tuple[str, str]:
    """(Gmail address, app password) setup screen se, ya developer ki ai/.env se. Na ho to khaali."""
    return os.getenv("GMAIL_ADDRESS", "").strip(), "".join(os.getenv("GMAIL_APP_PASSWORD", "").split())


def brave_key() -> str:
    """Zaroori nahi. Brave Search ki free key (2000 search/mahina) ho to research poore internet par."""
    return _key("BRAVE_API_KEY", r"brave[^\n]*?[-:=]\s*([\w\-]{20,})")


def tavily_key() -> str:
    """Zaroori nahi. apikeys.txt mein ho to research poore internet par hoti hai."""
    return _key("TAVILY_API_KEY", r"tavily[^\n]*?(tvly-[\w\-]{20,})")
