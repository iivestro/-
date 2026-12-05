# HADER public-site source-only migration

The public site currently depends on generated browser files committed alongside the TypeScript sources. Do not delete those files until artifact publishing works on the original URL.

## Cutover checklist

1. Merge the public package workflow only after the read-only build and reconstruction checks pass.
2. In repository Settings > Pages > Build and deployment > Source, select GitHub Actions. Keep the existing site URL and custom domain configuration unchanged.
3. From Actions > HADER reproducible public site package, run the main branch with publish enabled. The job builds from the locked compiler, verifies reconstructed output, packages the public assets and publishes the verified Pages artifact.
4. Confirm the publish and HTTP smoke checks pass. Check the live sign-in, navigation, and required public assets without modifying real medical records.
5. Enable repository Actions variable HADER_PAGES_ARTIFACT_DEPLOY with value true for automatic publishing after main merges.
6. Only after confirming the actual deployment, prepare a separate change to remove the tracked generated browser JavaScript. Update all checkout-based CI and local build consumers to generate from TypeScript, preserve the exact runtime URLs, and verify the public package and Django image. The current reconstruction check intentionally still requires tracked reference files until that separate change.
7. If cutover fails, disable the automatic deployment variable and restore the previous Pages publishing source while the tracked runtime still exists.

This preparation does not alter the Pages setting, publish automatically unless explicitly enabled, change Supabase/Django configuration, or exclude source files from Sonar analysis.

GitHub documentation: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

## Source-only branch merge gate

The source-only migration must stay draft until the previous tracked-runtime main revision has been successfully published using GitHub Actions, the actual site URL verified, and HADER_PAGES_ARTIFACT_DEPLOY set to true. Do not merge if Pages still publishes from a branch. The source-only CI regenerates every runtime twice and compares all previous tracked runtime bytes (except the comment-only stage transport copy, tested against compiler tokens) to the pinned pre-migration revision. After removal, rollback requires reverting the source-only merge before restoring branch publishing.
