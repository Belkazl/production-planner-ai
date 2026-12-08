# Public LiftOrbit website
`site.json` is the published website override. Empty keys keep the installed site unchanged.
- `nav`: ordered pairs of label/internal URL; `null` uses the installed site navigation.
- `css`: scoped overrides visual styling of the homepage, calculators, articles, cases and all other public pages. No scripts or external CSS imports.
- `pages`: existing public URL or a new URL under `/pages/<slug>/`; values contain `title`, `description`, `main` (static HTML). New pages are added to the sitemap. Do not copy the existing header, footer or analytics into `main`: the fixed website shell supplies them, and keeps both footer badges.
- `assets`: map of SHA256 filenames with `.webp`, `.png`, `.jpg`, or `.woff2` to standard Base64 bytes. Refer to them via `/assets/site/<filename>`.
- Existing Industries and Resources data paths continue working. Leave an existing page out of this overlay to keep its normal renderer. Account, planner, login, APIs, consent and access controls are outside the editor.
- On main the validated snapshot is promoted by the existing unprivileged publishing user. No new key, sudo rule, Docker permission or server restart. The previous working snapshot is automatically restored if checks fail.
