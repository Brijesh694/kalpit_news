import ipaddress
import socket
import time
from urllib.parse import urljoin, urlsplit

import feedparser
import httpx
from sqlalchemy.exc import IntegrityError

from app.database.models import PipelineSource

BUILTIN_SOURCES = {
    "google": "Google News RSS",
    "pib": "PIB RSS",
    "gdelt": "GDELT",
}
MAX_FEED_BYTES = 2 * 1024 * 1024


class FeedError(Exception):
    pass


def seed_pipeline_sources(db):
    existing = {key for key, in db.query(PipelineSource.key).all()}
    for key, name in BUILTIN_SOURCES.items():
        if key not in existing:
            db.add(PipelineSource(key=key, name=name))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()


def validate_feed_url(url):
    try:
        parsed = urlsplit(url)
        valid = parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password and parsed.port in (None, 443)
    except ValueError as exc:
        raise FeedError("Use a valid public HTTPS URL.") from exc
    if not valid:
        raise FeedError("Use a public HTTPS URL on port 443 without credentials.")
    return parsed.hostname


def fetch_public_feed(url):
    """Resolve each redirect once and send the TLS request to that exact public IP."""
    deadline = time.monotonic() + 15
    for _ in range(4):
        host = validate_feed_url(url)
        try:
            addresses = list(dict.fromkeys(
                row[4][0] for row in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
            ))
        except OSError as exc:
            raise FeedError("Could not resolve the feed hostname.") from exc
        if not addresses or any(
            not (address := ipaddress.ip_address(raw)).is_global or address.is_multicast
            for raw in addresses
        ):
            raise FeedError("The hostname must resolve only to public addresses.")
        # Prefer IPv4 for hosts that publish both families on IPv4-only deployments.
        ip = min(addresses, key=lambda address: ipaddress.ip_address(address).version)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise FeedError("The feed request timed out.")
        try:
            target = httpx.URL(url).copy_with(host=ip)
            with httpx.Client(timeout=min(remaining, 5), trust_env=False) as client:
                with client.stream("GET", target, headers={"Host": host, "User-Agent": "KalpitNewsBot/1.0"},
                                   extensions={"sni_hostname": host}) as response:
                    if response.is_redirect and response.headers.get("location"):
                        url = urljoin(url, response.headers["location"])
                        continue
                    if not response.is_success:
                        raise FeedError(f"The feed returned HTTP {response.status_code}.")
                    contents = bytearray()
                    for chunk in response.iter_bytes(chunk_size=16384):
                        if time.monotonic() > deadline or len(contents) + len(chunk) > MAX_FEED_BYTES:
                            raise FeedError("The feed exceeded the time or size limit.")
                        contents.extend(chunk)
                    return bytes(contents)
        except httpx.HTTPError as exc:
            raise FeedError("Could not connect to the feed.") from exc
    raise FeedError("The feed redirected too many times.")


def feed_entries(contents):
    parsed = feedparser.parse(contents)
    if not parsed.version:
        raise FeedError("The response is not an RSS or Atom feed.")
    return parsed.entries
