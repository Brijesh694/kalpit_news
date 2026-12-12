"""Duplicate detection for headlines.

Two levels:
  1. exact: same normalized headline -> same dedupe_key (sha1).
  2. near: token-set Jaccard similarity >= threshold (catches the same story
     reworded by different outlets, e.g. "Eisenkot assumes premiership" vs
     "Gadi Eisenkot takes over as Israel's prime minister").
"""
import hashlib
import re
import unicodedata
from typing import Iterable, Set

STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "after", "amid", "over", "into",
    "its", "his", "her", "their", "says", "said", "new", "news", "live", "update", "updates",
    "are", "was", "were", "has", "have", "been", "will", "who", "what", "why", "how", "about",
    "against", "between", "under", "more", "than", "also", "not", "but", "out", "one", "following",
}


def normalize_title(title: str) -> str:
    t = "".join(
        char if char.isalnum() or unicodedata.category(char).startswith("M") else " "
        for char in unicodedata.normalize("NFC", title or "").lower()
    )
    return re.sub(r"\s+", " ", t).strip()


def dedupe_key(title: str) -> str:
    return hashlib.sha1(normalize_title(title).encode("utf-8")).hexdigest()


def title_tokens(title: str) -> Set[str]:
    return {w for w in normalize_title(title).split() if len(w) > 2 and w not in STOPWORDS}


def jaccard(a: Set[str], b: Set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def same_story(a: Set[str], b: Set[str], threshold: float = 0.5) -> bool:
    """Two headlines describe the same story when they share >= 4 meaningful words and either
    their Jaccard similarity >= threshold or they cover >= two-thirds of the shorter headline."""
    if not a or not b:
        return False
    shared = len(a & b)
    if shared < 4:
        return False
    return jaccard(a, b) >= threshold or shared / min(len(a), len(b)) >= 0.66


def is_near_duplicate(title: str, known_token_sets: Iterable[Set[str]], threshold: float = 0.5) -> bool:
    toks = title_tokens(title)
    return any(same_story(toks, other, threshold) for other in known_token_sets)
