# Authenticated first-paint presentation fix

Base: the verified 4 December 2026 production release plus the Privacy settings footer update.

The patch wraps the existing authenticated HTML response, inserts a small CSS gate and early initializer in the head, reads the saved native language preference, and waits for the existing header/sidebar SDK, language, navigation, project manager and visible five-metric overview to initialize. Existing styles, translations, model, persistence and optimizer behavior are not rewritten. Login is unchanged. On an initialization failure, a localized retry panel replaces the loading indicator after 30 seconds.

## Verification performed

- Exact patch Git blob: `4d4427727b33db76509bffd71e49b0739e183293`.
- Node syntax and HTML/source transformation checks passed, including idempotence and unchanged login HTML.
- Offline Chromium synthetic-fixture tests passed: English default Projects, Russian Planning, English Planning, session English overriding a local Russian preference, and the localized recovery path.
- The first visible frame in each normal fixture showed the selected language and modern neutral sidebar. The Planning fixtures also showed all five KPI cards.
- The browser fixtures use simulated native initialization delays and storage values. They are not an acceptance test of the actual authenticated OVH runtime.

## Release status

Source patch prepared in a separate branch. Production deployment was not authorized by the current installation channel. No production source, user data or saved etalon was modified. Do not mark the release as accepted until the actual authenticated first visible frame and language switching have been tested on OVH, including a project-free account and an existing project.
