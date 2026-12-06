# Official HADER URL

The official public URL is https://iivestro.github.io/-/ . GitHub Pages always publishes the full verified _site artifact, not redirect documents. HADER_LEGACY_REDIRECT no longer controls any Pages deployment. The optional Cloudflare configuration remains available for rollback/testing, not as the public URL; it is not a prerequisite for publishing Pages. The independent Django/Nginx production settings are retained.

Every packaged HTML document continues to use hash-based CSP, strict-dynamic, SRI, no-referrer and HTTPS upgrades. The Pages deployment checks the original URL, HTML CSP, referrer metadata and script integrity, and rejects meta refresh redirects. GitHub Pages controls actual HTTP response headers; it does not support repository-defined X-Frame-Options, Permissions-Policy, nosniff or a custom CSP response header. frame-ancestors is not supported via CSP meta elements. No equivalent A+ HTTP-header grade is promised on this host. Full anti-framing HTTP headers require a host or domain that the operator controls.

No database, authentication endpoint or existing Cloudflare deployment is deleted.
