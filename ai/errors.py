"""Gemini ki galti ko aasaan English mein badalna (web par dikhti hai)."""

from google.genai import errors

from config import MissingKey


def friendly(exc: BaseException) -> str:
    if isinstance(exc, MissingKey):
        return "Gemini key not found. Check your apikeys.txt file."
    code = getattr(exc, "code", None) if isinstance(exc, errors.APIError) else None
    text = str(exc).lower()
    if code == 429 or "resource_exhausted" in text or "quota" in text:
        return "Your Gemini limit is used up for now. Try later, or check billing in Google AI Studio."
    if code in (401, 403) or "api key" in text:
        return "Gemini didn't accept your key. Check it in apikeys.txt."
    if code in (500, 502, 503, 504):
        return "Google's server is busy. Try again in a minute."
    if isinstance(exc, (OSError, TimeoutError)) or "connect" in text or "getaddrinfo" in text:
        return "No internet connection. Check it and try again."
    return "Something went wrong. Please try again."
