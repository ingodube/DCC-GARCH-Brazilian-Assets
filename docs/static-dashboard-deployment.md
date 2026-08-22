# Static dashboard deployment

The public site is a Vite build under `web/`. GitHub Pages is the only hosting target, and the deployment uses the free Pages/Actions path for this public repository. No payment card, commercial domain, backend service, runtime API, analytics beacon, or CDN is part of the architecture.

## Build sequence

1. Install the Python reference package and Node dependencies.
2. Validate the synchronized `en` and `pt-BR` catalogs.
3. Run Python lint, unit tests, and R/Python parity checks.
4. Generate `web/public/data` deterministically from the compact Parquet sources.
5. Run SCS/WebAssembly versus CVXPY/Clarabel parity for the default, class-exclusion, and custom quarterly cases.
6. Run TypeScript lint, unit tests, typecheck, and production build.
7. Upload `web/dist` with the official Pages artifact action and deploy it with the official Pages deployment action.

The production URL is `https://ingodube.github.io/DCC-GARCH-Brazilian-Assets/?lang=en`. The Portuguese interface is selected inside the application and uses the same analytical state.

## Data release rules

Only compact Parquet tables and deterministic browser shards are versioned. Full CSV result directories, local environments, caches, temporary visual reviews, logs, LaTeX intermediates, ZIP archives, and redundant reports remain local. No tracked file may exceed GitHub's 100 MB limit, and Git LFS is not used.

## Release checks

After deployment, confirm HTTP success, the six-trace overview contract, browser-side scenario execution, language switching without result loss, CSV download, console cleanliness, and same-origin network requests. Visual approval covers both locales at 1920×1080, 1440×900, 1366×768, 768×1024, and 390×844, plus representative 125% and 150% zoom equivalents.
