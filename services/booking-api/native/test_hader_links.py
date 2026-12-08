from django.template import Context, Template
from django.test import SimpleTestCase

from .templatetags.hader_links import https_target, local_path, page_query


class SafeLinkTests(SimpleTestCase):
    def test_internal_path_and_pagination(self):
        self.assertEqual(local_path("/portal/doctors?center=abc"), "portal/doctors?center=abc")
        self.assertEqual(page_query("?cursor=abc&next=2"), "cursor=abc&next=2")
        for value in (
            "javascript:alert(1)",
            "//foreign.example",
            "/\\foreign.example",
            "/\t/foreign.example",
            "https://foreign.example",
            None,
        ):
            self.assertEqual(local_path(value), "")
            self.assertEqual(page_query(value), "")

    def test_https_only_external_links(self):
        self.assertEqual(
            https_target("https://maps.example/path?q=clinic"), "maps.example/path?q=clinic"
        )
        for value in (
            "http://maps.example",
            "javascript:alert(1)",
            "https://user@maps.example",
            "https:///maps.example",
            "https://maps.example\\@foreign.example",
            " https://maps.example",
            None,
        ):
            self.assertEqual(https_target(value), "")

    def test_render_preserves_html_escaping_and_fixed_scheme(self):
        html = Template('{% load hader_links %}<a href="/{{ target|local_path }}">x</a>').render(
            Context({"target": "/portal/doctors?x=1&y=2"})
        )
        self.assertIn('href="/portal/doctors?x=1&amp;y=2"', html)
        html = Template('{% load hader_links %}<a href="/{{ target|local_path }}">x</a>').render(
            Context({"target": "//foreign.example"})
        )
        self.assertIn('href="/"', html)
