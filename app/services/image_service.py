import re
from typing import Dict, Iterable, List, Set, Tuple
from urllib.parse import parse_qsl, unquote, urlencode, urlparse, urlunparse
import httpx
from app.config import get_settings
from app.services.provider_health import record_provider_response

settings = get_settings()

CATEGORY_FALLBACK_POOLS: Dict[str, List[str]] = {
    "India": [
        "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1532375810709-75b1da00537c?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1540910419892-4a36d2c3266c?auto=format&fit=crop&w=1400&q=80",
    ],
    "Gujarat": [
        "https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1400&q=80",
    ],
    "World": [
        "https://images.unsplash.com/photo-1480714378408-67cf0d13bc1b?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=80",
    ],
    "Business": [
        "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?auto=format&fit=crop&w=1400&q=80",
    ],
    "Tech": [
        "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=80",
    ],
    "Sports": [
        "https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=1400&q=80",
        "https://images.unsplash.com/photo-1531415074968-036ba1b575da?auto=format&fit=crop&w=1400&q=80",
    ],
    "Entertainment": [
        "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1400&q=80",
    ],
    "Science": [
        "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80",
    ],
    "Health": [
        "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=80",
    ],
}

CATEGORY_FALLBACK_IMAGES: Dict[str, str] = {
    k: v[0] for k, v in CATEGORY_FALLBACK_POOLS.items()
}

HEADERS = {"User-Agent": "KalpitNewsBot/1.0 (https://news.kalpitevolution.com)"}

_STOP_WORDS = {
    "amid", "over", "after", "with", "from", "that", "this", "have", "been",
    "will", "into", "about", "under", "their", "they", "what", "when", "where",
    "which", "while", "more", "than", "says", "said", "ahead", "report",
    "latest", "update", "updates", "announces", "announced", "during", "across",
}
_DISALLOWED_EXTS = (".svg", ".ico", ".gif", ".tif", ".tiff")
_GRAPHIC_HINTS = (
    "icon", "logo", "emblem", "coat_of_arms", "coat-of-arms", "locator",
    "transparent", "blank_map", "flag_of_", "flag-of-", "_flag", "-flag",
    "seal_of_", "clapperboard", "symbol", "wordmark", "badge_of_", "badge-of_",
    "ensign", "crest",
)


def url_identity(url: str) -> str:
    """Canonical identity for an image URL so duplicates are caught across tracking/size params."""
    raw = (url or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw)
    netloc = parsed.netloc.lower()
    path = unquote(parsed.path).strip()

    if netloc in ("images.unsplash.com", "images.pexels.com"):
        return f"{netloc}{path.lower()}"

    if netloc.endswith("wikimedia.org"):
        # Collapse /thumb/.../1200px-File.jpg and /.../File.jpg to the underlying filename.
        parts = [p for p in path.split("/") if p]
        if parts:
            fname = parts[-1]
            if "/thumb/" in path and len(parts) >= 2:
                fname = parts[-2]
            return f"wikimedia:{fname.lower()}"

    kept_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if not k.lower().startswith("utm_")
    ]
    return urlunparse((parsed.scheme.lower(), netloc, path, "", urlencode(kept_params), ""))


def _build_excluded_set(exclude_urls: Iterable[str] | None) -> Set[str]:
    excluded: Set[str] = set()
    for u in exclude_urls or ():
        if u:
            excluded.add(u.strip())
            ident = url_identity(u)
            if ident:
                excluded.add(ident)
    return excluded


def _is_excluded(url: str, excluded: Set[str]) -> bool:
    if not url:
        return True
    s = url.strip()
    return s in excluded or url_identity(s) in excluded


def _is_bitmap_photo(url: str, *, mime: str | None = None, allow_graphics: bool = False) -> bool:
    if not url:
        return False
    parsed = urlparse(url)
    path = unquote(parsed.path).lower()
    if ".svg" in path or path.endswith(_DISALLOWED_EXTS):
        return False
    if mime:
        m = mime.lower()
        if "svg" in m or (m.startswith("image/") and m not in ("image/jpeg", "image/jpg", "image/png", "image/webp")):
            return False
    if not allow_graphics:
        filename = path.rsplit("/", 1)[-1]
        if any(hint in filename for hint in _GRAPHIC_HINTS):
            return False
    return True


def _is_landscape_enough(width: int | None, height: int | None) -> bool:
    if not width or not height:
        return True
    if width < 320 or height < 180:
        return False
    return width >= height * 0.9


def _clean_query(title: str, category: str) -> str:
    words = [
        w for w in re.sub(r"[^A-Za-z0-9\s]", " ", title or "").split()
        if len(w) > 3 and w.lower() not in _STOP_WORDS
    ]
    q = " ".join(words[:4]).strip()
    return q or category or "India news"


def _query_variants(title: str, category: str) -> List[str]:
    words = [
        w for w in re.sub(r"[^A-Za-z0-9\s]", " ", title or "").split()
        if len(w) > 3 and w.lower() not in _STOP_WORDS
    ]
    variants: List[str] = []
    for candidate in (
        " ".join(words[:4]).strip(),
        " ".join(words[:2]).strip(),
        f"{category} India" if category and category not in ("India", "World") else category,
        f"{category} news" if category else "",
        "India news",
    ):
        c = (candidate or "").strip()
        if c and c not in variants:
            variants.append(c)
    return variants


def _search_pexels(client: httpx.Client, query: str, excluded: Set[str]) -> Tuple[str, str] | None:
    if not settings.PEXELS_API_KEY:
        return None
    try:
        r = client.get(
            "https://api.pexels.com/v1/search",
            params={"query": query, "per_page": 10, "orientation": "landscape"},
            headers={"Authorization": settings.PEXELS_API_KEY},
        )
        record_provider_response("Pexels", r.status_code)
        if r.status_code == 200:
            for p in r.json().get("photos") or []:
                url = (p.get("src") or {}).get("large2x") or (p.get("src") or {}).get("large")
                if url and _is_bitmap_photo(url) and not _is_excluded(url, excluded):
                    return url, f"Pexels — {p.get('photographer', 'Contributor')}"
    except httpx.RequestError:
        record_provider_response("Pexels", None)
    except Exception:
        pass
    return None


def _search_unsplash(client: httpx.Client, query: str, excluded: Set[str]) -> Tuple[str, str] | None:
    if not settings.UNSPLASH_ACCESS_KEY:
        return None
    try:
        r = client.get(
            "https://api.unsplash.com/search/photos",
            params={"query": query, "per_page": 10, "orientation": "landscape"},
            headers={"Authorization": f"Client-ID {settings.UNSPLASH_ACCESS_KEY}"},
        )
        record_provider_response("Unsplash", r.status_code)
        if r.status_code == 200:
            for u in r.json().get("results") or []:
                url = (u.get("urls") or {}).get("regular")
                if url and _is_bitmap_photo(url) and not _is_excluded(url, excluded):
                    name = (u.get("user") or {}).get("name", "Contributor")
                    return url, f"Unsplash — {name}"
    except httpx.RequestError:
        record_provider_response("Unsplash", None)
    except Exception:
        pass
    return None


def _search_pixabay(client: httpx.Client, query: str, excluded: Set[str]) -> Tuple[str, str] | None:
    if not settings.PIXABAY_API_KEY:
        return None
    try:
        r = client.get(
            "https://pixabay.com/api/",
            params={
                "key": settings.PIXABAY_API_KEY,
                "q": query,
                "image_type": "photo",
                "orientation": "horizontal",
                "per_page": 10,
                "safesearch": "true",
            },
        )
        record_provider_response("Pixabay", r.status_code)
        if r.status_code == 200:
            for h in r.json().get("hits") or []:
                url = h.get("largeImageURL")
                if url and _is_bitmap_photo(url) and not _is_excluded(url, excluded):
                    return url, f"Pixabay — {h.get('user', 'Contributor')}"
    except httpx.RequestError:
        record_provider_response("Pixabay", None)
    except Exception:
        pass
    return None


def _pick_wiki_page_image(page: dict, excluded: Set[str], *, require_landscape: bool) -> Tuple[str, str] | None:
    candidates = []
    thumb = page.get("thumbnail") or {}
    orig = page.get("original") or {}
    orig_url = orig.get("source") or ""
    if orig_url and ".svg" in unquote(urlparse(orig_url).path).lower():
        return None
    # Prefer bounded thumbnail (1200px wide) when available, else original.
    for entry in (thumb, orig):
        url = entry.get("source")
        w, h = entry.get("width"), entry.get("height")
        if not url or _is_excluded(url, excluded):
            continue
        if not _is_bitmap_photo(url, allow_graphics=False):
            continue
        if require_landscape and not _is_landscape_enough(w, h):
            continue
        if w and w < 300:
            continue
        candidates.append((url, f"Wikipedia Commons — {page.get('title', 'Editorial')}"))
    return candidates[0] if candidates else None


def _search_wikipedia_pageimage(client: httpx.Client, query: str, excluded: Set[str]) -> Tuple[str, str] | None:
    try:
        r = client.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": query,
                "gsrlimit": 10,
                "prop": "pageimages",
                "piprop": "original|thumbnail",
                "pithumbsize": 1200,
                "format": "json",
            },
        )
        if r.status_code == 200:
            pages = list(((r.json().get("query") or {}).get("pages") or {}).values())
            pages.sort(key=lambda p: p.get("index", 999))
            for require_landscape in (True, False):
                for page in pages:
                    picked = _pick_wiki_page_image(page, excluded, require_landscape=require_landscape)
                    if picked:
                        return picked
    except Exception:
        pass
    return None


def _search_wikimedia(client: httpx.Client, query: str, excluded: Set[str]) -> Tuple[str, str] | None:
    try:
        r = client.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": f"{query} filetype:bitmap",
                "srnamespace": 6,
                "srlimit": 12,
                "format": "json",
            },
        )
        if r.status_code != 200:
            return None
        hits = (r.json().get("query") or {}).get("search") or []
        titles = []
        for h in hits:
            fname = h.get("title", "").replace("File:", "")
            if fname.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                titles.append(f"File:{fname}")
        if not titles:
            return None

        info = client.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "titles": "|".join(titles[:12]),
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
                "iiurlwidth": 1200,
                "format": "json",
            },
        )
        if info.status_code != 200:
            return None
        pages = list(((info.json().get("query") or {}).get("pages") or {}).values())
        rank = {t.replace(" ", "_").lower(): idx for idx, t in enumerate(titles)}
        pages.sort(key=lambda p: rank.get((p.get("title") or "").replace(" ", "_").lower(), 999))
        for require_landscape in (True, False):
            for page in pages:
                ii = (page.get("imageinfo") or [{}])[0]
                url = ii.get("thumburl") or ii.get("url")
                w = ii.get("thumbwidth") or ii.get("width")
                h = ii.get("thumbheight") or ii.get("height")
                mime = ii.get("mime")
                if not url or _is_excluded(url, excluded):
                    continue
                if not _is_bitmap_photo(url, mime=mime, allow_graphics=False):
                    continue
                if require_landscape and not _is_landscape_enough(w, h):
                    continue
                return url, "Wikimedia Commons"
    except Exception:
        pass
    return None


def _pick_unused_fallback(category: str, excluded: Set[str]) -> str:
    pool = list(CATEGORY_FALLBACK_POOLS.get(category, ()))
    for url in pool:
        if not _is_excluded(url, excluded):
            return url
    for cat_urls in CATEGORY_FALLBACK_POOLS.values():
        for url in cat_urls:
            if not _is_excluded(url, excluded):
                return url
    return CATEGORY_FALLBACK_IMAGES.get(category, CATEGORY_FALLBACK_IMAGES["India"])


def fetch_news_image(
    title: str,
    category: str,
    exclude_urls: Iterable[str] | None = None,
) -> Tuple[str, str]:
    """Fetch a unique, copyright-safe, non-SVG editorial image across configured providers."""
    excluded = _build_excluded_set(exclude_urls)
    queries = _query_variants(title, category)
    providers = (_search_pexels, _search_unsplash, _search_pixabay, _search_wikipedia_pageimage, _search_wikimedia)

    with httpx.Client(timeout=8.0, follow_redirects=True, headers=HEADERS) as client:
        for query in queries:
            for fn in providers:
                res = fn(client, query, excluded)
                if res:
                    return res

    return (
        _pick_unused_fallback(category, excluded),
        "Editorial Archive / Unsplash",
    )


def get_used_image_urls(db) -> Set[str]:
    """Return all image URLs currently referenced by articles in the database."""
    from app.database.models import NewsArticle

    return {
        row[0]
        for row in db.query(NewsArticle.primary_image_url)
        .filter(NewsArticle.primary_image_url.isnot(None))
        .all()
        if row[0]
    }
