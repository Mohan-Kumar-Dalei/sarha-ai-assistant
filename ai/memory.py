"""Sara ki pakki yaaddasht ka "dhoondne wala" hissa.

Yaadein MongoDB mein is PC par rehti hain. Pinecone (internet) par sirf unke number
(vectors) aur id jaate hain, asli baat nahi. Number se pata chalta hai kaunsi yaad
kis baat se milti hai, chahe language alag ho.
"""

import asyncio
import os

import httpx2
from google.genai import types

from config import pinecone_key

INDEX = "sarha"
DIMS = 768
EMBED_MODEL = "gemini-embedding-2"
SPACE = os.getenv("SARHA_MEMORY_SPACE", "main")  # test alag jagah hote hain
API = "https://api.pinecone.io"

_http: httpx2.AsyncClient | None = None
_host = ""
_lock = asyncio.Lock()


async def _call(method: str, url: str, **body) -> dict:
    global _http
    if not _http:
        headers = {"Api-Key": pinecone_key(), "X-Pinecone-API-Version": "2025-10"}
        _http = httpx2.AsyncClient(headers=headers, timeout=15)
    res = await _http.request(method, url, json=body or None)
    res.raise_for_status()
    return res.json() if res.content else {}


async def _index() -> str:
    """Hamare index ka pata; pehli baar ho to bana do. Baaki kisi index ko nahi chhoota."""
    global _host
    async with _lock:
        if _host:
            return _host
        found = {i["name"]: i for i in (await _call("GET", f"{API}/indexes")).get("indexes", [])}
        if INDEX not in found:
            spec = {"serverless": {"cloud": "aws", "region": "us-east-1"}}
            await _call("POST", f"{API}/indexes", name=INDEX, dimension=DIMS, metric="cosine", spec=spec)
        for _ in range(60):
            info = await _call("GET", f"{API}/indexes/{INDEX}")
            if info["status"]["ready"]:
                if info["dimension"] != DIMS:
                    raise RuntimeError("pinecone index has the wrong size")
                _host = f"https://{info['host']}"
                return _host
            await asyncio.sleep(1)
        raise TimeoutError("pinecone index not ready")


async def _embed(client, texts: list[str]) -> list[list[float]]:
    config = types.EmbedContentConfig(output_dimensionality=DIMS)
    results = await asyncio.gather(
        *(client.aio.models.embed_content(model=EMBED_MODEL, contents=t, config=config) for t in texts)
    )
    return [r.embeddings[0].values for r in results]


async def save(client, items: list[dict]):
    host = await _index()
    vectors = await _embed(client, [f"title: none | text: {i['text']}" for i in items])
    rows = [{"id": i["id"], "values": v} for i, v in zip(items, vectors)]
    await _call("POST", f"{host}/vectors/upsert", vectors=rows, namespace=SPACE)


async def search(client, query: str, k: int = 8) -> list[dict]:
    host, [vector] = await asyncio.gather(_index(), _embed(client, [f"task: search result | query: {query[:2000]}"]))
    res = await _call("POST", f"{host}/query", vector=vector, topK=k, namespace=SPACE)
    return [{"id": m["id"], "score": m["score"]} for m in res.get("matches", [])]


async def forget(ids: list[str] | None):
    """ids None ho to sab."""
    host = await _index()
    what = {"deleteAll": True} if ids is None else {"ids": ids}
    try:
        await _call("POST", f"{host}/vectors/delete", namespace=SPACE, **what)
    except httpx2.HTTPStatusError as exc:
        if exc.response.status_code != 404:  # wahan kuch tha hi nahi
            raise
