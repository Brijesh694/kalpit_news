"""Server-side SEO and answer-engine (AEO) metadata.

The React app is untouched. These helpers rewrite only the <head> of the
served index.html for article, home and admin routes, and build sitemap.xml
and llms.txt. Visible UI is unchanged.
"""
import html
import json
import re
from typing import Iterable, List

from app.config import get_settings
from app.database.models import NewsArticle
from app.utils.timeutil import ist_iso

settings = get_settings()
SITE_NAME = "Kalpit News"
LOGO_PATH = "/brand/png/logo-light.png"
DEFAULT_OG_IMAGE = "/brand/png/og-default-1200x630.png"


def _site() -> str:
    return settings.SITE_URL.rstrip("/")


def _esc(text: str) -> str:
    return html.escape(text or "", quote=True)


def _clip(text: str, n: int) -> str:
    text = re.sub(r"\s+", " ", (text or "")).strip()
    return text if len(text) <= n else text[: n - 1].rsplit(" ", 1)[0] + "…"


def _json_ld(obj: dict) -> str:
    # Escape "</" so the JSON can never close the script tag early.
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def _strip_head_tags(page: str) -> str:
    page = re.sub(r"<title>.*?</title>", "", page, flags=re.S | re.I)
    page = re.sub(r'<meta\s+name="(description|robots|author)"[^>]*>', "", page, flags=re.I)
    page = re.sub(r'<meta\s+(?:property|name)="(?:og:|twitter:|article:)[^"]*"[^>]*>', "", page, flags=re.I)
    page = re.sub(r'<link\s+rel="canonical"[^>]*>', "", page, flags=re.I)
    page = re.sub(r'<script\s+type="application/ld\+json">.*?</script>', "", page, flags=re.S | re.I)
    return page


def _inject(page: str, head_block: str) -> str:
    page = _strip_head_tags(page)
    return page.replace("</head>", head_block + "\n  </head>", 1)


def _meta_block(title: str, description: str, url: str, image: str, robots: str, og_type: str, site_name=SITE_NAME) -> List[str]:
    return [
        f"<title>{_esc(title)}</title>",
        f'<meta name="description" content="{_esc(description)}" />',
        f'<meta name="robots" content="{_esc(robots)}" />',
        f'<link rel="canonical" href="{_esc(url)}" />',
        f'<meta property="og:type" content="{og_type}" />',
        f'<meta property="og:site_name" content="{_esc(site_name)}" />',
        f'<meta property="og:title" content="{_esc(title)}" />',
        f'<meta property="og:description" content="{_esc(description)}" />',
        f'<meta property="og:url" content="{_esc(url)}" />',
        f'<meta property="og:image" content="{_esc(image)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{_esc(title)}" />',
        f'<meta name="twitter:description" content="{_esc(description)}" />',
        f'<meta name="twitter:image" content="{_esc(image)}" />',
    ]


def configured_logo(branding):
    path = (branding.logo_light if branding else None) or LOGO_PATH
    return _site() + path if path.startswith("/") else path


def home_head(page: str, branding=None) -> str:
    site_name = branding.site_name if branding else SITE_NAME
    title = f"{site_name} — India & the World, Every Minute"
    desc = "Factual breaking news, explainers and top stories from India, Gujarat and around the world, published every few minutes."
    url = f"{_site()}/"
    image = _site() + DEFAULT_OG_IMAGE
    lines = _meta_block(title, desc, url, image, "index, follow, max-image-preview:large, max-snippet:-1", "website", site_name)
    lines.append(f'<meta name="author" content="{_esc(site_name)} Desk" />')
    lines.append(
        '<script type="application/ld+json">'
        + _json_ld({
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "NewsMediaOrganization",
                    "@id": f"{_site()}/#org",
                    "name": site_name,
                    "url": _site(),
                    "logo": {"@type": "ImageObject", "url": configured_logo(branding)},
                },
                {
                    "@type": "WebSite",
                    "@id": f"{_site()}/#website",
                    "url": _site(),
                    "name": site_name,
                    "inLanguage": "en-IN",
                    "publisher": {"@id": f"{_site()}/#org"},
                },
            ],
        })
        + "</script>"
    )
    return _inject(page, "\n    ".join(lines))


def noindex_head(page: str, title: str = f"{SITE_NAME}") -> str:
    lines = [f"<title>{_esc(title)}</title>", '<meta name="robots" content="noindex, nofollow" />']
    return _inject(page, "\n    ".join(lines))


def category_head(page, category, branding=None):
    base = _site()
    site_name = branding.site_name if branding else SITE_NAME
    title = f"{category.name} News | {site_name}"
    description = _clip(category.seo_intro or f"Latest {category.name} news from {site_name}.", 160)
    return _inject(page, "\n".join(_meta_block(
        title, description, f"{base}/category/{category.slug}", base + DEFAULT_OG_IMAGE, "index, follow", "website", site_name,
    )))


def privacy_head(page: str, branding=None) -> str:
    base = _site()
    site_name = branding.site_name if branding else SITE_NAME
    title = f"Privacy Policy | {site_name}"
    description = f"Privacy policy, DPDP compliance, cookie usage, and reader data practices for {site_name}."
    return _inject(page, "\n".join(_meta_block(
        title, description, f"{base}/privacy-policy", base + DEFAULT_OG_IMAGE, "index, follow", "website", site_name,
    )))


def article_head(page: str, art: NewsArticle, branding=None, index=True) -> str:
    base = _site()
    url = f"{base}/news/{art.slug}"
    site_name = branding.site_name if branding else SITE_NAME
    title = f"{_clip(art.title, 110)} | {site_name}"
    desc = _clip(art.summary or art.title, 160)
    image = art.primary_image_url or (base + DEFAULT_OG_IMAGE)
    if image.startswith("/"):
        image = base + image
    published = ist_iso(art.published_at) or ""
    modified = ist_iso(art.updated_at or art.published_at) or ""
    tags = [t.strip() for t in (art.tags or "").split(",") if t.strip()][:6]

    robots = "index, follow, max-image-preview:large, max-snippet:-1" if index else "noindex, follow"
    lines = _meta_block(title, desc, url, image, robots, "article", site_name)
    lines += [
        f'<meta name="author" content="{_esc(site_name)} Desk" />',
        f'<meta property="article:published_time" content="{published}" />',
        f'<meta property="article:modified_time" content="{modified}" />',
        f'<meta property="article:section" content="{_esc(art.category or "India")}" />',
    ]
    lines += [f'<meta property="article:tag" content="{_esc(t)}" />' for t in tags]

    takeaways = []
    faq_items = []
    try:
        takeaways = json.loads(art.key_takeaways) if art.key_takeaways else []
        faq_items = json.loads(art.faq) if art.faq else []
    except Exception:
        pass

    news = {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        "headline": _clip(art.title, 110),
        "description": desc,
        "image": [image],
        "datePublished": published,
        "dateModified": modified,
        "articleSection": art.category or "India",
        "keywords": tags,
        "inLanguage": art.language or "en",
        "isAccessibleForFree": True,
        "author": {"@type": "Organization", "name": f"{site_name} Desk", "url": base},
        "publisher": {
            "@type": "NewsMediaOrganization",
            "name": site_name,
            "url": base,
            "logo": {"@type": "ImageObject", "url": configured_logo(branding)},
        },
        "mainEntityOfPage": {"@type": "WebPage", "@id": url},
    }
    if takeaways:
        news["abstract"] = _clip(" ".join(str(t) for t in takeaways), 500)
    lines.append('<script type="application/ld+json">' + _json_ld(news) + "</script>")

    faq = [f for f in faq_items if isinstance(f, dict) and f.get("q") and f.get("a")]
    if faq:
        lines.append(
            '<script type="application/ld+json">'
            + _json_ld({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": _clip(f["q"], 300),
                     "acceptedAnswer": {"@type": "Answer", "text": _clip(f["a"], 800)}}
                    for f in faq
                ],
            })
            + "</script>"
        )

    lines.append(
        '<script type="application/ld+json">'
        + _json_ld({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Home", "item": base + "/"},
                {"@type": "ListItem", "position": 2, "name": art.category or "India", "item": base + "/"},
                {"@type": "ListItem", "position": 3, "name": _clip(art.title, 110), "item": url},
            ],
        })
        + "</script>"
    )
    return _inject(page, "\n    ".join(lines))


def build_sitemap(articles: Iterable[NewsArticle], categories=()) -> str:
    base = _site()
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
           'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">']
    out.append(f"  <url><loc>{base}/</loc><changefreq>always</changefreq><priority>1.0</priority></url>")
    out.append(f"  <url><loc>{base}/privacy-policy</loc><changefreq>monthly</changefreq><priority>0.4</priority></url>")
    for slug, in categories:
        out.append(f"  <url><loc>{_esc(base + '/category/' + slug)}</loc></url>")
    for a in articles:
        img = a.primary_image_url
        if img and img.startswith("/"):
            img = base + img
        out.append("  <url>")
        out.append(f"    <loc>{_esc(base + '/news/' + a.slug)}</loc>")
        out.append(f"    <lastmod>{ist_iso(a.updated_at or a.published_at)}</lastmod>")
        out.append("    <changefreq>hourly</changefreq>")
        out.append("    <priority>0.8</priority>")
        if img and img.startswith("http"):
            out.append(f"    <image:image><image:loc>{_esc(img)}</image:loc>"
                       f"<image:title>{_esc(_clip(a.title, 150))}</image:title></image:image>")
        out.append("  </url>")
    out.append("</urlset>")
    return "\n".join(out) + "\n"


def build_llms_txt(articles: Iterable[NewsArticle]) -> str:
    base = _site()
    lines = [
        f"# {SITE_NAME}",
        "",
        "> Kalpit News publishes factual, AI-drafted and desk-reviewed news briefs on India, Gujarat, "
        "the world, business, tech, sports, entertainment, science and health. Articles are published "
        "every few minutes in India Standard Time (IST).",
        "",
        "## Latest articles",
    ]
    for a in articles:
        lines.append(f"- [{a.title}]({base}/news/{a.slug}): {_clip(a.summary or '', 200)}")
    lines += ["", "## Optional", f"- [Sitemap]({base}/sitemap.xml)", f"- [Home]({base}/)"]
    return "\n".join(lines) + "\n"
