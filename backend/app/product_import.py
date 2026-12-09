"""Scrapes product name, price, and image from a product page's Open Graph tags and HTML.

There is no free Amazon product API available for this project, so this parses the public
page markup instead. That markup can change at any time without notice, so this is inherently
fragile and may need upkeep as Amazon's page structure evolves.
"""
import ipaddress
import re
import socket
from dataclasses import dataclass
from html import unescape
from urllib.parse import urlparse

import httpx

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)
_TIMEOUT_SECONDS = 5.0

_PRICE_META_PROPERTIES = ("og:price:amount", "product:price:amount")
_PRICE_RE = re.compile(r"\$\s?(\d[\d,]*\.\d{2})")

# Only these storefronts are accepted; this also closes off SSRF (fetching internal/
# cloud-metadata addresses) since the server fetches whatever URL the client supplies.
_ALLOWED_HOST_SUFFIXES = (
    "amazon.com", "amazon.co.uk", "amazon.ca", "amazon.de", "amazon.fr", "amazon.it",
    "amazon.es", "amazon.in", "amazon.co.jp", "amazon.com.au", "amazon.com.mx",
    "amazon.com.br", "amazon.nl", "amazon.se", "amazon.pl", "amazon.sg", "amazon.ae",
    "amazon.sa", "amazon.eg", "amazon.com.tr",
)

_NOT_AN_AMAZON_LINK = "That link doesn't look like an Amazon product page. Paste a link from amazon.com or another Amazon storefront."


def _is_allowed_amazon_host(hostname: str) -> bool:
    """Return True if hostname is exactly an allowed Amazon domain or a subdomain of one."""
    hostname = hostname.lower()
    return any(hostname == suffix or hostname.endswith(f".{suffix}") for suffix in _ALLOWED_HOST_SUFFIXES)


def _resolves_to_public_address(hostname: str) -> bool:
    """Return True if every address hostname resolves to is a public (non-private/loopback/link-local) IP."""
    try:
        infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            return False
    return True


def _validate_product_url(url: str) -> None:
    """Raise ProductImportError unless url is an https link to an allowed Amazon storefront host."""
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ProductImportError("Only https Amazon product links are supported.")
    if parsed.username or parsed.password:
        raise ProductImportError(_NOT_AN_AMAZON_LINK)
    hostname = parsed.hostname or ""
    if not _is_allowed_amazon_host(hostname):
        raise ProductImportError(_NOT_AN_AMAZON_LINK)
    if not _resolves_to_public_address(hostname):
        raise ProductImportError("Couldn't resolve that link to a product page.")


@dataclass
class ProductInfo:
    """Product fields extracted from a fetched page."""

    name: str
    price: float
    image_url: str | None


class ProductImportError(Exception):
    """Raised with a user-facing detail message when a product page can't be fetched or parsed."""


def _meta_content(html: str, prop: str) -> str | None:
    """Return the content attribute of the first <meta> tag with the given property, in either attribute order."""
    tag_match = re.search(rf'<meta\b[^>]*?property=["\']{re.escape(prop)}["\'][^>]*?>', html, re.IGNORECASE)
    if not tag_match:
        return None
    content_match = re.search(r'''content=(["'])(.*?)\1''', tag_match.group(0), re.IGNORECASE | re.DOTALL)
    return unescape(content_match.group(2)) if content_match else None


def _extract_price(html: str) -> float | None:
    """Return a dollar price from an og/product price meta tag, or the first $NN.NN found in the page."""
    for prop in _PRICE_META_PROPERTIES:
        content = _meta_content(html, prop)
        if content:
            try:
                return float(content)
            except ValueError:
                continue
    match = _PRICE_RE.search(html)
    if not match:
        return None
    return float(match.group(1).replace(",", ""))


def fetch_product_info(url: str) -> ProductInfo:
    """Fetch the product page at url and extract its title, price, and main image; raise ProductImportError on any failure."""
    _validate_product_url(url)
    try:
        response = httpx.get(
            url,
            headers={"User-Agent": _USER_AGENT},
            timeout=_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
        if response.is_redirect:
            raise ProductImportError("That link redirected somewhere else. Paste the direct Amazon product page URL.")
        response.raise_for_status()
    except httpx.TimeoutException as exc:
        raise ProductImportError("Timed out fetching that product page. Try again in a moment.") from exc
    except httpx.HTTPStatusError as exc:
        raise ProductImportError(
            f"The product page returned an error (status {exc.response.status_code})."
        ) from exc
    except httpx.HTTPError as exc:
        raise ProductImportError("Couldn't fetch that product page. Check the link and try again.") from exc

    html = response.text
    name = _meta_content(html, "og:title")
    image_url = _meta_content(html, "og:image")
    price = _extract_price(html)

    if not name or price is None:
        raise ProductImportError(
            "Couldn't find a product name and price on that page. Try a different product link."
        )

    return ProductInfo(name=name.strip(), price=price, image_url=image_url)
