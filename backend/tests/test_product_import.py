from __future__ import annotations

import httpx
import pytest

from app import product_import


def _fake_get(html: str, status_code: int = 200):
    """Build a replacement for httpx.get that returns a fixed HTML body without any real network call."""

    def get(url, headers=None, timeout=None, follow_redirects=None):
        return httpx.Response(status_code, text=html, request=httpx.Request("GET", url))

    return get


def _raising_get(exc: Exception):
    """Build a replacement for httpx.get that raises exc instead of making a network call."""

    def get(url, headers=None, timeout=None, follow_redirects=None):
        raise exc

    return get


PRODUCT_HTML = """
<html><head>
<meta property="og:title" content="Super Lego Set">
<meta property="og:image" content="https://images.example.com/lego.jpg">
</head><body>
<span class="a-price"><span class="a-offscreen">$19.99</span></span>
</body></html>
"""


class TestFetchProductInfo:
    def test_extracts_name_price_and_image_from_og_tags(self, monkeypatch):
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(PRODUCT_HTML))
        product = product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
        assert product.name == "Super Lego Set"
        assert product.price == 19.99
        assert product.image_url == "https://images.example.com/lego.jpg"

    def test_handles_reversed_attribute_order(self, monkeypatch):
        html = (
            '<meta content="Reversed Title" property="og:title">'
            '<meta content="https://images.example.com/x.jpg" property="og:image">'
            "<p>$5.00</p>"
        )
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(html))
        product = product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
        assert product.name == "Reversed Title"
        assert product.image_url == "https://images.example.com/x.jpg"
        assert product.price == 5.00

    def test_prefers_price_meta_tag_over_regex(self, monkeypatch):
        html = (
            '<meta property="og:title" content="Widget">'
            '<meta property="og:price:amount" content="42.50">'
            "<p>unrelated $1.00 mentioned elsewhere</p>"
        )
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(html))
        product = product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
        assert product.price == 42.50

    def test_missing_title_and_price_raises_import_error(self, monkeypatch):
        monkeypatch.setattr(product_import.httpx, "get", _fake_get("<html><body>no meta here</body></html>"))
        with pytest.raises(product_import.ProductImportError, match="Couldn't find a product name and price"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_missing_price_only_raises_import_error(self, monkeypatch):
        html = '<meta property="og:title" content="No Price Here">'
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(html))
        with pytest.raises(product_import.ProductImportError):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_http_error_status_raises_import_error(self, monkeypatch):
        monkeypatch.setattr(product_import.httpx, "get", _fake_get("not found", status_code=404))
        with pytest.raises(product_import.ProductImportError, match="status 404"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_timeout_raises_import_error(self, monkeypatch):
        monkeypatch.setattr(
            product_import.httpx, "get", _raising_get(httpx.TimeoutException("timed out"))
        )
        with pytest.raises(product_import.ProductImportError, match="Timed out"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_connection_error_raises_import_error(self, monkeypatch):
        monkeypatch.setattr(
            product_import.httpx, "get", _raising_get(httpx.ConnectError("boom"))
        )
        with pytest.raises(product_import.ProductImportError, match="Couldn't fetch that product page"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
