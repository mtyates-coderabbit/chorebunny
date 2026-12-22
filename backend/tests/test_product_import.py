from __future__ import annotations

import socket

import httpx
import pytest

from app import product_import


@pytest.fixture(autouse=True)
def _fake_public_dns(monkeypatch):
    """Make amazon.com-style hostnames resolve to a fake public IP so tests never hit real DNS/network."""

    def getaddrinfo(host, port, *args, **kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))]

    monkeypatch.setattr(product_import.socket, "getaddrinfo", getaddrinfo)


def _fake_get(html: str, status_code: int = 200, response_headers: dict | None = None):
    """Build a replacement for httpx.get that returns a fixed HTML body without any real network call."""

    def get(url, headers=None, timeout=None, follow_redirects=None, **kwargs):
        return httpx.Response(status_code, text=html, headers=response_headers, request=httpx.Request("GET", url))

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

    @pytest.mark.parametrize(
        ("secondary_price", "expected_price"),
        [
            ('<meta property="product:price:amount" content="25.75">', 25.75),
            ('<meta property="product:price:amount" content="unavailable">', 1234.56),
        ],
        ids=["secondary-meta-tag", "formatted-page-price"],
    )
    def test_falls_back_when_primary_price_tag_is_invalid(
        self, monkeypatch: pytest.MonkeyPatch, secondary_price: str, expected_price: float
    ) -> None:
        html = (
            '<meta property="og:title" content="  Build Kit  ">'
            '<meta property="og:price:amount" content="unavailable">'
            f"{secondary_price}<p>$ 1,234.56</p><p>$9.99</p>"
        )
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(html))

        product = product_import.fetch_product_info("https://www.amazon.co.uk/dp/B000TEST")

        assert product == product_import.ProductInfo(
            name="Build Kit", price=expected_price, image_url=None
        )

    def test_rejects_a_page_with_a_price_but_no_title(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(product_import.httpx, "get", _fake_get("<p>$12.95</p>"))

        with pytest.raises(product_import.ProductImportError, match="Couldn't find a product name and price"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_preserves_quotes_and_decodes_metadata_once(self, monkeypatch):
        html = """
        <meta content="Kid's Kit &amp; Tools" property="og:title">
        <meta property="og:image" content='https://images.example.com/x?a="kit"&amp;b=1&amp;label=&amp;amp;'>
        <meta property="og:price:amount" content="19.99">
        """
        monkeypatch.setattr(product_import.httpx, "get", _fake_get(html))
        product = product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
        assert product.name == "Kid's Kit & Tools"
        assert product.image_url == 'https://images.example.com/x?a="kit"&b=1&label=&amp;'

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


class TestUrlValidation:
    """Guards against SSRF: the server fetches whatever URL is supplied, so it must refuse anything
    that isn't a genuine Amazon storefront link."""

    def _assert_rejected_without_network_call(self, monkeypatch, url: str, match: str):
        def get(*args, **kwargs):
            raise AssertionError("httpx.get should never be called for a rejected URL")

        monkeypatch.setattr(product_import.httpx, "get", get)
        with pytest.raises(product_import.ProductImportError, match=match):
            product_import.fetch_product_info(url)

    def test_rejects_non_amazon_host(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "https://evil.example.com/product", "doesn't look like an Amazon product page"
        )

    def test_rejects_amazon_lookalike_host(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "https://amazon.com.evil.example.com/product", "doesn't look like an Amazon product page"
        )

    def test_rejects_internal_host(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "https://localhost/admin", "doesn't look like an Amazon product page"
        )

    def test_rejects_cloud_metadata_host(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "https://169.254.169.254/latest/meta-data/", "doesn't look like an Amazon product page"
        )

    def test_rejects_non_https_scheme(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "http://www.amazon.com/dp/B000TEST", "Only https"
        )

    def test_rejects_embedded_credentials(self, monkeypatch):
        self._assert_rejected_without_network_call(
            monkeypatch, "https://user:pass@www.amazon.com/dp/B000TEST", "doesn't look like an Amazon product page"
        )

    def test_rejects_amazon_host_that_resolves_to_a_private_address(self, monkeypatch):
        def getaddrinfo(host, port, *args, **kwargs):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 0))]

        monkeypatch.setattr(product_import.socket, "getaddrinfo", getaddrinfo)

        def get(*args, **kwargs):
            raise AssertionError("httpx.get should never be called when DNS resolves to a private address")

        monkeypatch.setattr(product_import.httpx, "get", get)
        with pytest.raises(product_import.ProductImportError, match="Couldn't resolve that link"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")

    def test_rejects_mixed_public_and_loopback_dns_results(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            product_import.socket,
            "getaddrinfo",
            lambda *_: [
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0)),
                (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("::1", 0, 0, 0)),
            ],
        )
        self._assert_rejected_without_network_call(
            monkeypatch, "https://www.amazon.com/dp/B000TEST", "Couldn't resolve that link"
        )

    def test_reports_dns_lookup_failure_without_fetching(self, monkeypatch: pytest.MonkeyPatch) -> None:
        def unavailable_dns(*_: object) -> None:
            raise socket.gaierror(socket.EAI_NONAME, "Hostname not found")

        monkeypatch.setattr(product_import.socket, "getaddrinfo", unavailable_dns)
        self._assert_rejected_without_network_call(
            monkeypatch, "https://www.amazon.com/dp/B000TEST", "Couldn't resolve that link"
        )

    def test_rejects_redirect_response(self, monkeypatch):
        def redirect(url: str, *, follow_redirects: bool, **_: object) -> httpx.Response:
            assert follow_redirects is False
            return httpx.Response(
                302, headers={"location": "https://other.example/"}, request=httpx.Request("GET", url)
            )

        monkeypatch.setattr(product_import.httpx, "get", redirect)
        with pytest.raises(product_import.ProductImportError, match="redirected"):
            product_import.fetch_product_info("https://www.amazon.com/dp/B000TEST")
