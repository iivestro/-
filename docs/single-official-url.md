# Single official URL

Official public URL: https://worker.kraram481.workers.dev/

The GitHub Pages deployment remains unchanged until the repository Actions variable HADER_LEGACY_REDIRECT is explicitly set to true. Before enabling it, verify real sign-in, registration, booking, offer, admin and other portal flows on the official origin. Update any approved Supabase Auth redirect URLs, email confirmation/reset links, and push configuration where necessary. Sessions and service workers are origin-specific; old users may need to sign in again. The legacy static redirects deliberately do not forward query parameters or URL fragments (which can contain credentials). Old authentication links should be reissued on the official origin.

After verification set HADER_LEGACY_REDIRECT=true in Settings > Secrets and variables > Actions > Variables and run the public site package workflow on main with publish=true. The old Pages artifact becomes a redirect-only site, mapping known HTML pages to the same destination path. Cloudflare continues to build the full site independently. Roll back by setting the variable to false and republishing. No repository, DNS or backend deletion is necessary. GitHub Pages cannot issue a configurable HTTP 301; the generated documents use HTML refresh and fallback links. Cached older service workers may require clearing site data.
