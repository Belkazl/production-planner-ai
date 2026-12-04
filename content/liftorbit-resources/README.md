# LiftOrbit content-only publication

After the one-time administrator installation is verified, a merge to main changing `content/liftorbit-resources/articles/` or `content/liftorbit-resources/photos/` triggers the publish workflow. The production environment uses the existing OVH SSH account and pinned host key. It transfers one validated JSON data snapshot into /opt/liftorbit/editorial/publish. No sudo, Docker command, application code change or server restart occurs during article publication. The existing five original articles remain present even when the new content directory is empty. Their exact paths may be edited with structured overrides; other existing pages cannot be overwritten.

## Per-article file
Use `articles/<slug>.json`, with exactly:
- path: "/guides/<slug>/"
- title, description, lead, tag
- published, modified: ISO date YYYY-MM-DD, not in the future
- cover: photo record
- blocks: structured array (heading, paragraph, note, list, table, links, photo, screenshot)

Photo record: asset (SHA256 hex of optimized WebP, whose filename is `photos/<asset>.webp`), alt, caption, author, source (verified Wikimedia Commons file page), license (CC0 1.0 or supported CC BY/CC BY-SA), nonAI: true. For each article use unique actual photos, 1440x810 cover and 1120x630 inline, each <=500 KB, stripped metadata; obtain and verify commercial reuse terms and attribution before committing. Do not copy restricted stock originals or claim that a third-party factory is a client. No AI images. The validator checks the declared metadata and file format, not the truth of source licensing, so editorial review remains required.

Blocks: `{"type":"heading","text":"..." }`, `{"type":"paragraph","text":"..." }`, `{"type":"note","text":"..." }`, `{"type":"list","ordered":true,"items":["..."]}`, `{"type":"table","headers":["..."],"rows":[["..."]]}`, `{"type":"links","items":[{"text":"...","href":"/resources/"}]}`, `{"type":"photo","photo":{...}}`, `{"type":"screenshot","name":"starter-schedule","alt":"...","caption":"..."}`. Plain text only, not raw HTML or scripts. Screenshot names starter-overview, starter-orders, starter-equipment, starter-schedule reference the actual existing synthetic demo screenshots.

Run `node ops/ovh/editorial-autopublish-20261204/pack.mjs content/liftorbit-resources /tmp/liftorbit-snapshot.json` before proposing a PR. Snapshot cap 32 MiB, 150 articles, 500 photos. Do not overwrite or delete earlier articles unless specifically requested. An invalid snapshot is rejected, and an unsuccessful live deployment restores the previous validated snapshot. Keep the approved root-installed renderer unchanged when publishing routine articles.
