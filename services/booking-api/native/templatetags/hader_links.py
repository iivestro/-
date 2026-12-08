"""Build safe href components for Django templates with literal URL prefixes."""

from urllib.parse import urlsplit

from django import template

register = template.Library()


def clean(value):
    if not isinstance(value, str) or not value or value != value.strip():
        return ""
    if "\\" in value or any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        return ""
    return value


@register.filter
def local_path(value):
    value = clean(value)
    if not value.startswith("/") or value.startswith("//"):
        return ""
    try:
        parsed = urlsplit(value)
        if parsed.scheme or parsed.netloc:
            return ""
    except ValueError:
        return ""
    return value[1:]


@register.filter
def page_query(value):
    value = clean(value)
    return value[1:] if value.startswith("?") else ""


@register.filter
def https_target(value):
    value = clean(value)
    try:
        parsed = urlsplit(value)
        if (
            parsed.scheme == "https"
            and parsed.hostname
            and not parsed.username
            and not parsed.password
            and value[:8].lower() == "https://"
            and value[8:9] != "/"
        ):
            return value[8:]
    except ValueError:
        pass
    return ""
