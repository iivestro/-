# Cloudflare Workers static preview

The connected Worker is named `worker`. This configuration targets only the generated public website, never the repository root, backend, or database. No custom domain or production DNS change is included.

In the Workers Builds dashboard verify Root directory is the repository root. The Wrangler configuration defines the build command; keep the dashboard Build command empty so it is not run twice. Use `npx wrangler deploy` for the production branch and the dashboard's version-preview command for other branches. Verify that the configured production branch is main before activating a version.

The build uses the locked portal dependencies and generates the same hash-protected pages as the GitHub Pages artifact. The Cloudflare-only _headers and _redirects files are generated with --cloudflare. The existing GitHub Pages build does not emit them. Preview the Worker and test its HTTP headers and authenticated workflows using disposable fixtures before changing any domain or production traffic. Supabase remains the current backend; its allowed origins and authentication settings may need the new Worker origin before using it.

If Cloudflare still reports failure, inspect the authenticated build log in Settings > Builds. GitHub's external check contains the build ID but not the actual log.
