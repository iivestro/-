# HADER deployment scope

The product target is two native apps (HADER and HADER Pro) and a Django administration website/API on a dedicated verified HTTPS origin, not a public patient/provider website.

Until verified cutover, keep the existing legacy GitHub Pages site at https://iivestro.github.io/-/ as a fallback. Its workflow publishes the complete verified _site artifact, never an automatic redirect to the optional Cloudflare host. HADER_LEGACY_REDIRECT no longer controls publication. Existing Cloudflare configuration and tests are retained for optional manual inspection in HADER optional legacy Cloudflare live check; an HTTP 403 from that unrelated host is not a mobile/API release failure. A manual check still fails on an actual 403. No security checks are suppressed on the independent backend.

GitHub Pages controls the actual response headers. Its HTML CSP, SRI and referrer meta remain, but it cannot provide custom anti-framing or other response headers through repository files. The independent Nginx/Django production profile controls its own HTTPS and headers.

The previous website, database and Supabase are not deleted. Retire the fallback only after native device tests, verified independent deployment and explicit cutover approval.
