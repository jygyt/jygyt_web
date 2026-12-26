#!/usr/bin/env python3
"""End-to-end smoke test for a running Nav Portal deployment.

Verifies:
1. /health reports db=up and sessionStore=up
2. /, /software, /admin/ return clean UTF-8 HTML under Accept-Encoding: gzip, deflate, br
   (catching SSI + upstream gzip leaks such as raw 0x1f 0x8b bytes in HTML)
3. /uploads/releases/* is blocked with HTTP 403
4. /api/public/bootstrap returns valid JSON structure
5. Optional admin login -> /api/auth/me -> /api/auth/logout flow
"""

from __future__ import annotations

import argparse
import gzip
import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any

GZIP_MAGIC = b"\x1f\x8b"


def decode_http_body(raw: bytes, content_encoding: str | None) -> bytes:
    if content_encoding and "gzip" in content_encoding.lower():
        return gzip.decompress(raw)
    return raw


def validate_health_payload(payload: dict[str, Any]) -> None:
    if payload.get("status") != "ok":
        raise AssertionError(f"unexpected health status: {payload!r}")
    if payload.get("db") != "up":
        raise AssertionError(f"db is not up: {payload!r}")
    if payload.get("sessionStore") != "up":
        raise AssertionError(f"sessionStore is not up: {payload!r}")


def validate_html_response(
    path: str,
    raw: bytes,
    content_encoding: str | None,
    *,
    require_og_title: bool = False,
) -> str:
    body = decode_http_body(raw, content_encoding)
    if GZIP_MAGIC in body:
        raise AssertionError(
            f"{path} contains raw gzip magic bytes (0x1f 0x8b) inside HTML; check Nginx SSI Accept-Encoding"
        )
    try:
        html = body.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise AssertionError(f"{path} is not valid UTF-8 HTML: {exc}") from exc
    if "<html" not in html.lower():
        raise AssertionError(f"{path} did not return an HTML document")
    if require_og_title and 'property="og:title"' not in html:
        raise AssertionError(f"{path} is missing SSI-injected og:title meta tag")
    return html


def run_smoke_test(
    base_url: str,
    username: str | None = None,
    password: str | None = None,
    timeout: float = 15.0,
) -> None:
    base = base_url.rstrip("/")
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

    def request(
        path: str,
        *,
        method: str = "GET",
        json_body: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        req_headers = dict(headers or {})
        data: bytes | None = None
        if json_body is not None:
            data = json.dumps(json_body).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(base + path, data=data, headers=req_headers, method=method)
        try:
            with opener.open(req, timeout=timeout) as resp:
                return resp.status, {k.lower(): v for k, v in resp.headers.items()}, resp.read()
        except urllib.error.HTTPError as err:
            return err.code, {k.lower(): v for k, v in err.headers.items()}, err.read()

    # 1. Health endpoint
    status, hdrs, raw = request("/health")
    assert status == 200, f"GET /health expected 200, got {status}: {raw[:200]!r}"
    health = json.loads(decode_http_body(raw, hdrs.get("content-encoding")).decode("utf-8"))
    validate_health_payload(health)
    print(f"[PASS] GET /health -> {health}")

    # 2. Portal & Admin pages with browser Accept-Encoding
    browser_headers = {"Accept-Encoding": "gzip, deflate, br"}
    for path, require_og in [("/", True), ("/software", True), ("/admin/", False)]:
        status, hdrs, raw = request(path, headers=browser_headers)
        assert status == 200, f"GET {path} expected 200, got {status}"
        html = validate_html_response(
            path, raw, hdrs.get("content-encoding"), require_og_title=require_og
        )
        print(
            f"[PASS] GET {path} -> 200 (encoding={hdrs.get('content-encoding')}, chars={len(html)})"
        )

    # 3. Direct /uploads/releases/ access must be denied
    status, _, _ = request("/uploads/releases/smoke-forbidden.apk")
    assert status == 403, f"GET /uploads/releases/* expected 403, got {status}"
    print("[PASS] GET /uploads/releases/smoke-forbidden.apk -> 403")

    # 4. Public bootstrap API
    status, hdrs, raw = request("/api/public/bootstrap", headers=browser_headers)
    assert status == 200, f"GET /api/public/bootstrap expected 200, got {status}"
    boot = json.loads(decode_http_body(raw, hdrs.get("content-encoding")).decode("utf-8"))
    data_obj = boot.get("data", boot)
    for key in ("settings", "groups", "sites"):
        if key not in data_obj:
            raise AssertionError(f"/api/public/bootstrap missing key {key!r}")
    print(
        f"[PASS] GET /api/public/bootstrap -> groups={len(data_obj['groups'])}, sites={len(data_obj['sites'])}"
    )

    # 5. Optional auth flow
    if username and password:
        status, hdrs, raw = request(
            "/api/auth/login",
            method="POST",
            json_body={"username": username, "password": password},
        )
        assert status == 200, f"POST /api/auth/login expected 200, got {status}: {raw[:200]!r}"
        cookies = [c.name for c in cj]
        assert "sa_token" in cookies, f"sa_token cookie missing after login: {cookies}"
        print("[PASS] POST /api/auth/login -> 200 (sa_token cookie issued)")

        status, hdrs, raw = request("/api/auth/me")
        assert status == 200, f"GET /api/auth/me expected 200, got {status}"
        me = json.loads(decode_http_body(raw, hdrs.get("content-encoding")).decode("utf-8"))
        actual_user = me.get("data", {}).get("username")
        assert actual_user == username, f"GET /api/auth/me expected {username!r}, got {actual_user!r}"
        print(f"[PASS] GET /api/auth/me -> 200 (user={actual_user})")

        status, _, _ = request("/api/auth/logout", method="POST")
        assert status == 200, f"POST /api/auth/logout expected 200, got {status}"
        print("[PASS] POST /api/auth/logout -> 200")


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke test a running Nav Portal deployment")
    parser.add_argument(
        "--base-url",
        default=os.environ.get("SMOKE_BASE_URL", "http://127.0.0.1:8080"),
        help="Deployment base URL (default: http://127.0.0.1:8080)",
    )
    parser.add_argument(
        "--username",
        default=os.environ.get("SMOKE_ADMIN_USERNAME"),
        help="Optional admin username to verify login/me/logout flow",
    )
    parser.add_argument(
        "--password",
        default=os.environ.get("SMOKE_ADMIN_PASSWORD"),
        help="Optional admin password to verify login/me/logout flow",
    )
    parser.add_argument("--timeout", type=float, default=15.0)
    args = parser.parse_args()

    try:
        run_smoke_test(
            base_url=args.base_url,
            username=args.username,
            password=args.password,
            timeout=args.timeout,
        )
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        return 1
    print("SMOKE TEST PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
