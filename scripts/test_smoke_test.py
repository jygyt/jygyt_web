import gzip
import unittest

from smoke_test import validate_health_payload, validate_html_response


class SmokeTestValidationTests(unittest.TestCase):
    def test_validate_health_payload_accepts_healthy_and_rejects_degraded(self):
        validate_health_payload({"status": "ok", "db": "up", "sessionStore": "up"})

        with self.assertRaises(AssertionError):
            validate_health_payload({"status": "ok", "db": "up", "sessionStore": "down"})

        with self.assertRaises(AssertionError):
            validate_health_payload({"status": "error", "db": "up", "sessionStore": "up"})

    def test_validate_html_response_detects_nested_gzip_ssi_leak(self):
        good_html = (
            b'<!doctype html><html><head><title>Portal</title>'
            b'<meta property="og:title" content="Portal" /></head><body></body></html>'
        )
        compressed = gzip.compress(good_html)
        decoded = validate_html_response("/", compressed, "gzip", require_og_title=True)
        self.assertIn("og:title", decoded)

        # Simulate Nginx SSI splicing a gzipped upstream response inside uncompressed HTML
        # and then gzipping the outer response.
        leaked_inner = b'<!doctype html><html><head>' + gzip.compress(b"<title>X</title>") + b"</head></html>"
        outer_gzipped = gzip.compress(leaked_inner)
        with self.assertRaisesRegex(AssertionError, "raw gzip magic bytes"):
            validate_html_response("/", outer_gzipped, "gzip", require_og_title=True)

    def test_validate_html_response_requires_og_title_when_requested(self):
        no_og = b"<!doctype html><html><head><title>Fallback</title></head><body></body></html>"
        with self.assertRaisesRegex(AssertionError, "og:title"):
            validate_html_response("/", no_og, None, require_og_title=True)
        # Admin page does not use SSI og:title
        validate_html_response("/admin/", no_og, None, require_og_title=False)


if __name__ == "__main__":
    unittest.main()
