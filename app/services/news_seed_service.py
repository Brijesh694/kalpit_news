import json
import re
from app.utils.timeutil import ist_date_str, ist_now, utcnow
from typing import List
from sqlalchemy.orm import Session
from app.database.models import NewsArticle

CATEGORIES = [
    "India",
    "Gujarat",
    "World",
    "Business",
    "Tech",
    "Sports",
    "Entertainment",
    "Science",
    "Health",
]

SEED_ARTICLES = [
    {
        "slug": "rbi-keeps-repo-rate-steady-inflation-outlook-2026",
        "title": "RBI Monetary Policy Committee Holds Repo Rate Steady as Growth Outlook Firms",
        "category": "Business",
        "article_type": "BREAKING",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 9.1,
        "primary_image_url": "https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?auto=format&fit=crop&w=1400&q=80",
        "summary": "The central bank maintained its benchmark lending rate while projecting steady domestic demand and moderating food inflation through the fiscal year.",
        "tags": "RBI,Monetary Policy,Inflation,Indian Economy",
    },
    {
        "slug": "gujarat-renewable-energy-corridor-kutch-milestone",
        "title": "Gujarat Expands Hybrid Renewable Energy Park Capacity in Kutch District",
        "category": "Gujarat",
        "article_type": "REPORT",
        "region": "Gujarat",
        "status": "PUBLISHED",
        "quality_score": 8.9,
        "primary_image_url": "https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=1400&q=80",
        "summary": "State energy planners commissioned new solar-wind transmission substations in Kutch to supply clean power to industrial corridors across western India.",
        "tags": "Gujarat,Kutch,Renewable Energy,Infrastructure",
    },
    {
        "slug": "india-digital-public-infrastructure-global-summit",
        "title": "India Expands Digital Public Infrastructure Partnerships Across Twelve Nations",
        "category": "India",
        "article_type": "BREAKING",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 9.0,
        "primary_image_url": "https://images.unsplash.com/photo-1532375810709-75b1da00537c?auto=format&fit=crop&w=1400&q=80",
        "summary": "New bilateral agreements will share open-source digital identity and instant payment rails with partner ministries across Asia, Africa, and Latin America.",
        "tags": "India,DPI,UPI,Governance",
    },
    {
        "slug": "global-semiconductor-supply-chain-resilience-2026",
        "title": "Semiconductor Packaging Capacity Surges Across Asia as AI Server Demand Grows",
        "category": "Tech",
        "article_type": "EXPLAINER",
        "region": "World",
        "status": "PUBLISHED",
        "quality_score": 8.7,
        "primary_image_url": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=80",
        "summary": "Foundries and assembly plants are accelerating investments in advanced packaging lines to ease bottlenecks for data-center processors.",
        "tags": "Semiconductors,AI Hardware,Technology,Supply Chain",
    },
    {
        "slug": "ahmedabad-metro-phase-two-commuter-ridership",
        "title": "Ahmedabad-Gandhinagar Metro Corridor Records Highest Daily Commuter Ridership",
        "category": "Gujarat",
        "article_type": "REPORT",
        "region": "Gujarat",
        "status": "PUBLISHED",
        "quality_score": 8.6,
        "primary_image_url": "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1400&q=80",
        "summary": "Integrated feeder buses and QR ticketing boosted weekday travel along the corridor connecting commercial hubs in Ahmedabad with GIFT City and Gandhinagar.",
        "tags": "Ahmedabad,Gujarat,Metro Rail,Urban Transit",
    },
    {
        "slug": "india-test-cricket-series-bowling-rotation-plan",
        "title": "Indian Selectors Outline Pace Rotation Strategy Ahead of Five-Test Away Tour",
        "category": "Sports",
        "article_type": "REPORT",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 8.5,
        "primary_image_url": "https://images.unsplash.com/photo-1531415074968-036ba1b575da?auto=format&fit=crop&w=1400&q=80",
        "summary": "Team management confirmed workload caps for fast bowlers while backing domestic red-ball performers for the upcoming overseas calendar.",
        "tags": "Cricket,India,Test Series,Sports",
    },
    {
        "slug": "un-climate-adaptation-fund-urban-heat-action",
        "title": "Global Cities Adopt Heat-Action Protocols Ahead of Peak Summer Forecasts",
        "category": "World",
        "article_type": "EXPLAINER",
        "region": "World",
        "status": "PUBLISHED",
        "quality_score": 8.8,
        "primary_image_url": "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=80",
        "summary": "Municipal authorities across South Asia and Europe are deploying cool-roof mandates, early-warning alerts, and shaded transit shelters.",
        "tags": "Climate,World,Cities,Public Health",
    },
    {
        "slug": "isro-next-gen-ocean-observation-satellite-prep",
        "title": "ISRO Completes Thermal Vacuum Tests on Next-Generation Ocean Observation Payload",
        "category": "Science",
        "article_type": "REPORT",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 9.2,
        "primary_image_url": "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80",
        "summary": "The spacecraft will track cyclone formation, coastal currents, and sea-surface temperatures across the Indian Ocean basin.",
        "tags": "ISRO,Space,Science,India",
    },
    {
        "slug": "indian-cinema-regional-box-office-expansion-2026",
        "title": "Regional Language Releases Drive Record Multiplex Occupancy Across Tier-2 Cities",
        "category": "Entertainment",
        "article_type": "REPORT",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 8.4,
        "primary_image_url": "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1400&q=80",
        "summary": "Exhibitors reported strong weekend turnout in Gujarat, Maharashtra, and southern states as dubbed and original titles expanded screen counts.",
        "tags": "Cinema,Entertainment,India,Box Office",
    },
    {
        "slug": "icmr-telemedicine-rural-cardiac-screening-rollout",
        "title": "Public Health Clinics Expand AI-Assisted Cardiac Screening Across Rural Districts",
        "category": "Health",
        "article_type": "EXPLAINER",
        "region": "India",
        "status": "PUBLISHED",
        "quality_score": 8.7,
        "primary_image_url": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=80",
        "summary": "Primary health centers are linking portable ECG units with district cardiologists to cut diagnostic delays for rural patients.",
        "tags": "Health,Telemedicine,India,Public Health",
    },
    {
        "slug": "election-commission-booth-level-verification-review",
        "title": "Election Authorities Review Booth-Level Verification Ahead of State Assembly Polls",
        "category": "India",
        "article_type": "REPORT",
        "region": "India",
        "status": "IN_REVIEW",
        "quality_score": 7.8,
        "primary_image_url": "https://images.unsplash.com/photo-1540910419892-4a36d2c3266c?auto=format&fit=crop&w=1400&q=80",
        "summary": "Held for editorial desk verification: draft report summarizing updated electoral roll timelines and polling-station accessibility checks.",
        "tags": "Elections,India,Governance",
    },
]


def _build_body(title: str, summary: str, category: str) -> str:
    return f"""## Key Context
{summary}

## What Happened
Officials and sector analysts reviewed the latest developments in {category} on {ist_now().strftime('%d %B %Y')} (IST). Stakeholders emphasized measurable implementation milestones, transparent public reporting, and coordination across state and central agencies.

## Why It Matters
For readers following {category}, the announcement clarifies near-term timelines, budget commitments, and operational benchmarks that affect households, businesses, and local institutions.

## Ground Impact & Timeline
- **Immediate phase:** Operational guidelines and administrative circulars take effect this quarter.
- **Regional rollout:** Implementation teams in Gujarat and key metropolitan centres will track weekly metrics.
- **Public review:** Progress dashboards and compliance filings will be updated regularly.

## Key Takeaways
- Verified factual briefing prepared by the Kalpit News Desk.
- Covers immediate policy impact, regional execution, and public timelines.
- Updated continuously as official notifications are released.
"""


def make_article_code(seq: int) -> str:
    return f"KN-{ist_date_str()}-{seq:04d}"


def seed_initial_news(db: Session) -> int:
    # Demo seeds carry templated bodies, so they are only created when explicitly enabled.
    from app.config import get_settings
    if not get_settings().SEED_DEMO_ARTICLES:
        return 0
    if db.query(NewsArticle).count() > 0:
        return 0
    now = utcnow()
    created = 0
    for idx, item in enumerate(SEED_ARTICLES, start=1):
        body = _build_body(item["title"], item["summary"], item["category"])
        takeaways = json.dumps([
            item["summary"],
            f"Category focus: {item['category']} ({item['region']}).",
            "Prepared by Kalpit News Desk with IST timestamped updates.",
        ])
        faq = json.dumps([
            {"q": f"What is the main update in {item['category']}?", "a": item["summary"]},
            {"q": "Who published this report?", "a": "This factual briefing was compiled by the Kalpit News Desk."},
        ])
        art = NewsArticle(
            slug=item["slug"],
            article_code=make_article_code(idx),
            title=item["title"],
            summary=item["summary"],
            content=body,
            category=item["category"],
            article_type=item["article_type"],
            region=item["region"],
            status=item["status"],
            quality_score=item["quality_score"],
            word_count=max(920, len(body.split()) * 6),
            primary_image_url=item["primary_image_url"],
            image_attribution="Editorial Stock",
            is_ai_image=False,
            is_pinned=(idx == 1),
            key_takeaways=takeaways,
            faq=faq,
            tags=item["tags"],
            likes_count=(18 - idx) if item["status"] == "PUBLISHED" else 0,
            shares_count=(7 if idx < 5 else 2) if item["status"] == "PUBLISHED" else 0,
            views_count=240 + idx * 35,
            published_at=now - timedelta(minutes=idx * 5),
            created_at=now - timedelta(minutes=idx * 5),
        )
        db.add(art)
        created += 1
    db.commit()
    return created


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s[:90] or f"news-{int(ist_now().timestamp())}"
