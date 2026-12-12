import re
from typing import Dict, Tuple
import httpx
from app.config import get_settings
from app.services.provider_health import record_provider_response

settings = get_settings()

CATEGORY_FALLBACK_IMAGES: Dict[str, str] = {
    "India": "https://images.unsplash.com/photo-1532375810709-75b1da00537c?auto=format&fit=crop&w=1400&q=80",
    "Gujarat": "https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=1400&q=80",
    "World": "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=80",
    "Business": "https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?auto=format&fit=crop&w=1400&q=80",
    "Tech": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=80",
    "Sports": "https://images.unsplash.com/photo-1531415074968-036ba1b575da?auto=format&fit=crop&w=1400&q=80",
    "Entertainment": "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1400&q=80",
    "Science": "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80",
    "Health": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=80",
}

HEADERS = {"User-Agent": "KalpitNewsBot/1.0 (https://news.kalpitevolution.com)"}


def _clean_query(title: str, category: str) -> str:
    words = [w for w in re.sub(r"[^A-Za-z0-9\s]", " ", title or "").split() if len(w) > 3]
    q = " ".join(words[:4]).strip()
    return q or category or "India news"


def _search_pexels(client: httpx.Client, query: str) -> Tuple[str, str] | None:
    if not settings.PEXELS_API_KEY:
        return None
    try:
        r = client.get(
            "https://api.pexels.com/v1/search",
            params={"query": query, "per_page": 3, "orientation": "landscape"},
            headers={"Authorization": settings.PEXELS_API_KEY},
        )
        record_provider_response("Pexels", r.status_code)
        if r.status_code == 200:
            photos = r.json().get("photos") or []
            if photos:
                p = photos[0]
                return p["src"]["large2x"], f"Pexels — {p.get('photographer', 'Contributor')}"
    except httpx.RequestError:
        record_provider_response("Pexels", None)
    except Exception:
        pass
    return None


def _search_unsplash(client: httpx.Client, query: str) -> Tuple[str, str] | None:
    if not settings.UNSPLASH_ACCESS_KEY:
        return None
    try:
        r = client.get(
            "https://api.unsplash.com/search/photos",
            params={"query": query, "per_page": 3, "orientation": "landscape"},
            headers={"Authorization": f"Client-ID {settings.UNSPLASH_ACCESS_KEY}"},
        )
        record_provider_response("Unsplash", r.status_code)
        if r.status_code == 200:
            results = r.json().get("results") or []
            if results:
                u = results[0]
                name = (u.get("user") or {}).get("name", "Contributor")
                return u["urls"]["regular"], f"Unsplash — {name}"
    except httpx.RequestError:
        record_provider_response("Unsplash", None)
    except Exception:
        pass
    return None


def _search_pixabay(client: httpx.Client, query: str) -> Tuple[str, str] | None:
    if not settings.PIXABAY_API_KEY:
        return None
    try:
        r = client.get(
            "https://pixabay.com/api/",
            params={"key": settings.PIXABAY_API_KEY, "q": query, "image_type": "photo", "per_page": 3, "safesearch": "true"},
        )
        record_provider_response("Pixabay", r.status_code)
        if r.status_code == 200:
            hits = r.json().get("hits") or []
            if hits:
                h = hits[0]
                return h["largeImageURL"], f"Pixabay — {h.get('user', 'Contributor')}"
    except httpx.RequestError:
        record_provider_response("Pixabay", None)
    except Exception:
        pass
    return None


def _search_wikipedia_pageimage(client: httpx.Client, query: str) -> Tuple[str, str] | None:
    try:
        r = client.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": query,
                "gsrlimit": 3,
                "prop": "pageimages",
                "piprop": "original|thumbnail",
                "pithumbsize": 1200,
                "format": "json",
            },
        )
        if r.status_code == 200:
            pages = (r.json().get("query") or {}).get("pages") or {}
            for page in pages.values():
                img = (page.get("original") or {}).get("source") or (page.get("thumbnail") or {}).get("source")
                if img and not img.lower().endswith(".svg"):
                    return img, f"Wikipedia Commons — {page.get('title', 'Editorial')}"
    except Exception:
        pass
    return None


def _search_wikimedia(client: httpx.Client, query: str) -> Tuple[str, str] | None:
    try:
        r = client.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": f"{query} filetype:bitmap",
                "srnamespace": 6,
                "srlimit": 5,
                "format": "json",
            },
        )
        if r.status_code == 200:
            hits = (r.json().get("query") or {}).get("search") or []
            for h in hits:
                fname = h.get("title", "").replace("File:", "")
                if not fname.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                    continue
                info = client.get(
                    "https://commons.wikimedia.org/w/api.php",
                    params={
                        "action": "query",
                        "titles": f"File:{fname}",
                        "prop": "imageinfo",
                        "iiprop": "url",
                        "iiurlwidth": 1200,
                        "format": "json",
                    },
                )
                pages = (info.json().get("query") or {}).get("pages") or {}
                for page in pages.values():
                    ii = (page.get("imageinfo") or [{}])[0]
                    url = ii.get("thumburl") or ii.get("url")
                    if url:
                        return url, "Wikimedia Commons"
    except Exception:
        pass
    return None


def fetch_news_image(title: str, category: str) -> Tuple[str, str]:
    """Fetch a copyright-safe editorial image across Pexels, Unsplash, Pixabay, Wikipedia, and Wikimedia."""
    query = _clean_query(title, category)
    with httpx.Client(timeout=8.0, follow_redirects=True, headers=HEADERS) as client:
        for fn in (_search_pexels, _search_unsplash, _search_pixabay, _search_wikipedia_pageimage, _search_wikimedia):
            res = fn(client, query)
            if res:
                return res
    return (
        CATEGORY_FALLBACK_IMAGES.get(category, CATEGORY_FALLBACK_IMAGES["India"]),
        "Editorial Archive / Unsplash",
    )
