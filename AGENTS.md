# Developing HADER

- Keep the GitHub Pages backend configuration and the independent Django deployment separately testable. Test mutations with synthetic records on disposable PostgreSQL.
- Edit portal TypeScript in `web/portals` or `src` and generate untracked runtime assets with `npm run build --prefix web/portals`. Keep HTML event bindings in TypeScript.
- Record scoped migration evidence in `infra/staging/portal-contract-evidence.json`. Name the test, Django routes and behaviour verified. Use `python infra/staging/contracts.py --check --report` for the count and outstanding list. One contract can cover several legacy operations, so review the test scope before claiming parity.
- Compare `python infra/staging/portal_controls.py` with `infra/staging/portal-controls.csv` after changing original portal HTML. The CSV counts static occurrences. Describe the actions actually exercised when reporting dynamic coverage.
- Use `bash infra/staging/verify.sh` for the disposable HTTPS journeys, PostgreSQL, scanner, backup restore and load. Evaluate errors and latency by operation. Report active sessions, registered accounts and test topology with capacity results.
- Run `npm run typecheck --prefix apps` and `npm run test:contracts --prefix apps` for mobile changes. Validate the production manifest and fail-closed behavior without a configured backend in CI. Synthetic mobile records belong only in test fixtures. Use the production source exporter when preparing a hosting handoff.
