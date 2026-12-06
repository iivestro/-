# Static hosting HTTP security headers — preview only

GitHub Pages serves the current public `https://iivestro.github.io/-/` URL and does not allow these custom response headers. The independent Nginx configuration already sets all six. This candidate does not modify the live GitHub Pages URL, Nginx, Django, Supabase, or mobile configuration.

For an isolated Cloudflare Pages preview (never publish the repository root), use Node 22 and Python 3. The public-only package is generated with the existing reproducible build. Build command, from the repository root:

```sh
npm ci --ignore-scripts --prefix web/portals && python3 tests/reconstruct_runtime.py && python3 tests/build_public_site.py && cp infra/static-preview/_headers _site/_headers
```

Publish directory: `_site`. Use a separate preview project, with access restrictions where available. Do not send real credentials, personal or medical records to an unverified deployment. `X-Robots-Tag` is not access control.

The CSP candidate allows only the existing pinned SRI-protected Supabase CDN script and configured legacy production Supabase origin in addition to same-origin resources. No inline script or eval permission is included. Inline styles remain temporarily permitted because the 16 current HTML pages use inline styling. Camera and geolocation remain available to the same origin for existing care workflows. Validate dynamic requests, resources and browser CSP violations before adoption; extend only with justified exact sources or refactor the source. The production Django policies are separate and must not be weakened.

Before any switch: use a staging backend and synthetic accounts, validate authentication, origin-specific CORS (including balsam-push), confirmation redirect URLs (including the hardcoded representative redirect), push subscriptions, uploads, location, all portals, and mobile links. The existing production Supabase configuration is embedded in the generated legacy runtime, so do not use this build with any real accounts on a preview domain. A staging-backed variant must be validated before public promotion. Do not broaden CORS to `*` or disable CSP. Keep GitHub Pages serving the existing site until the replacement has passed all gates. A new hostname cannot change HTTP response headers returned by github.io.

Check the deployed preview (not a local HTML meta tag) using `curl -fsSI https://<preview-host>/` and repeat for the other HTML pages. Require HSTS >= 31536000, an enforced CSP with no unsafe-inline or unsafe-eval in script-src, X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, and Permissions-Policy. Run an independent headers scan on the new hostname. No external deployment or scan is asserted by adding these files.
