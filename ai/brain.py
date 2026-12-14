"""Chhote-chhote sawaal awaaz wale model (Gemini Live) se.

Chat wale model free mein din ke 500 sawaal hi lete hain. Live model par roz ki aisi had nahi,
isliye mood pehchaanna jaise peeche ke kaam isi se hote hain, aur had khatam ho to chat bhi.
"""

import asyncio
import re
import time

from google.genai import types

from config import LIVE_MODEL

_off: dict[str, float] = {}  # jinki aaj ki had khatam hai: kab tak na poochhein


def alive(models: list[str]) -> list[str]:
    return [m for m in models if _off.get(m, 0) < time.monotonic()]


def failed(model: str, exc: BaseException) -> None:
    """Din ki had khatam ho to is model par baar-baar waqt mat gawao."""
    text = str(exc)
    if "PerDay" in text or "per-day" in text:
        wait = re.search(r"retryDelay\W+(\d+)", text)
        _off[model] = time.monotonic() + min(int(wait[1]) if wait else 3600, 3600)


def _config(**more) -> types.LiveConnectConfig:
    return types.LiveConnectConfig(response_modalities=["AUDIO"], **more)


async def first(make, patience: float, tries: int = 4):
    """Live line kabhi-kabhi bina jawab ke atak jaati hai: der ho to doosri bhi shuru, jo pehle bole wahi."""
    running: set[asyncio.Task] = set()
    problem: BaseException = TimeoutError("Google ne der kar di")
    try:
        for n in range(1, tries + 1):
            running.add(asyncio.create_task(make()))
            done, running = await asyncio.wait(running, timeout=patience * (3 if n == tries else 1), return_when=asyncio.FIRST_COMPLETED)
            for t in done:
                if not t.exception():
                    return t.result()
                problem = t.exception()
        raise problem
    finally:
        for t in running:
            t.cancel()


async def choose(client, system: str, talk: str, tools: list[types.FunctionDeclaration], patience: float = 12) -> tuple[list, str]:
    """Agla kadam: (kaun se tool bulane hain, ya poora jawab). Research jaise kaam ke liye."""
    return await first(lambda: _choose(client, system, talk, tools), patience, 3)


async def _choose(client, system, talk, tools) -> tuple[list, str]:
    done = types.FunctionDeclaration(
        name="final_answer",
        description="Give the finished answer, complete and in full. Call this once you need no other tool.",
        parameters=types.Schema(type=types.Type.OBJECT, properties={"text": types.Schema(type=types.Type.STRING)}, required=["text"]),
    )
    config = _config(
        system_instruction=f"{system}\n\nYou never speak. Your only reply is tool calls: the tools you need next, or final_answer.",
        tools=[types.Tool(function_declarations=[*tools, done])],
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    said = ""
    async with asyncio.timeout(60):
        async with client.aio.live.connect(model=LIVE_MODEL, config=config) as session:
            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=talk)]), turn_complete=True)
            async for msg in session.receive():
                if msg.tool_call and (calls := msg.tool_call.function_calls):
                    last = next((c for c in calls if c.name == "final_answer"), None)
                    others = [c for c in calls if c is not last]
                    return others, "" if others else str((last.args or {}).get("text") or "")
                if (sc := msg.server_content) and sc.output_transcription and sc.output_transcription.text:
                    said += sc.output_transcription.text  # tool bhool kar bolne lage to wahi jawab
    if said.strip():
        return [], said.strip()
    raise RuntimeError("no answer")


async def answer(client, system: str, parts: list[types.Part], schema: types.Schema, patience: float = 3.5):
    """Ek sawaal, ek jawab (schema jaisa). Model bolta nahi, sirf "answer" tool bulata hai."""
    return await first(lambda: _answer(client, system, parts, schema), patience)


async def _answer(client, system, parts, schema):
    plain = schema.type == types.Type.OBJECT
    params = schema if plain else types.Schema(type=types.Type.OBJECT, properties={"value": schema}, required=["value"])
    tool = types.FunctionDeclaration(name="answer", description="Your answer. Always call this, right away, exactly once.", parameters=params)
    config = _config(
        system_instruction=f"{system}\n\nYou never speak. Your only reply is one call to the tool `answer`.".strip(),
        tools=[types.Tool(function_declarations=[tool])],
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    async with asyncio.timeout(45):
        async with client.aio.live.connect(model=LIVE_MODEL, config=config) as session:
            await session.send_client_content(turns=types.Content(role="user", parts=parts), turn_complete=True)
            async for msg in session.receive():
                if msg.tool_call and msg.tool_call.function_calls:
                    got = msg.tool_call.function_calls[0].args or {}
                    return got if plain else got.get("value")
    raise RuntimeError("no answer")


def chat_line(client, system: str, tools):
    """Likhi hui chat ke liye line; jawab uske bolne ke likhit roop se aata hai."""
    return client.aio.live.connect(
        model=LIVE_MODEL,
        config=_config(
            system_instruction=system + "\n\nThey are reading your reply as text in a chat, so no sounds and no stage directions.",
            tools=tools,
            output_audio_transcription=types.AudioTranscriptionConfig(),
        ),
    )
