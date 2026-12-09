"""Scrapes product name, price, and image from a product page's Open Graph tags and HTML.

There is no free Amazon product API available for this project, so this parses the public
page markup instead. That markup can change at any time without notice, so this is inherently
fragile and may need upkeep as Amazon's page structure evolves.
"""
import re
from dataclasses import dataclass

import httpx

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)
_TIMEOUT_SECONDS = 5.0

_PRICE_META_PROPERTIES = ("og:price:amount", "product:price:amount")
_PRICE_RE = re.compile(r"\$\s?(\d[\d,]*\.\d{2})")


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
    content_match = re.search(r'content=["\']([^"\']*)["\']', tag_match.group(0), re.IGNORECASE)
    return content_match.group(1) if content_match else None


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
    try:
        response = httpx.get(
            url,
            headers={"User-Agent": _USER_AGENT},
            timeout=_TIMEOUT_SECONDS,
            follow_redirects=True,
        )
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
