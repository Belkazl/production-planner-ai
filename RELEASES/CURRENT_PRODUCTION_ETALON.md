# Current production etalon

## Current user-approved live code: LiftOrbit, 4 December 2026

**The user explicitly approved this version as the canonical production etalon.** This supersedes all earlier active code pointers; historical etalons remain preserved.

- **Live planner:** https://app.liftorbit.app/
- **Infrastructure:** OVH (not Railway).
- **Pinned release commit:** `39568c1c2318924eb685f8d58614c84b2d6c0d3e`.
- **Pinned release branch:** [etalon/production-2026-12-04-current-candidate-kpis](https://github.com/Belkazl/production-planner-ai/tree/etalon/production-2026-12-04-current-candidate-kpis). This freezes the Git release history, not every server-side source file.
- **Verified KPI deployment:** [run 47307184974](https://github.com/Belkazl/production-planner-ai/actions/runs/47307184974), success.
- **Verified project activation deployment:** [run 47301895835](https://github.com/Belkazl/production-planner-ai/actions/runs/47301895835), success.
- **Actual OVH source snapshot:** private server directory `~/liftorbit-migration/etalon-snapshots/production-2026-12-04-current-candidate-kpis/`, containing `source.tar.gz` and `manifest.json`.
- **Snapshot SHA-256:** `9172c24827d7e45a6d9e45002c130e489d75080ea391b2047473b436efd00e8a`.
- **Snapshot timestamp:** 2026-12-04T09:49:40.664162Z.
- **Scope:** 149 source/build/asset files, 3,054,295 uncompressed source bytes; 845,388 archive bytes. App and GA source trees only, with non-source files and runtime secrets excluded. Manifest records individual SHA-256, path, size and mode. Archive bytes and live source hashes were independently compared before finalization.
- **Snapshot verification:** [run 47310116496](https://github.com/Belkazl/production-planner-ai/actions/runs/47310116496), archive verified, server health checked before and after snapshot. No deployment or restart performed.

### Accepted functional contract

1. Five draggable KPI priorities determine the winning valid plan lexicographically: orders on time, production duration, operator wait, equipment idle time, batch/cycle count, in the user's selected order. Priorities remain locked during the run.
2. Intermediate KPI display shows real evaluated feasible candidates independently of incumbent selection; a worse candidate must be allowed to appear. All five metrics describe the same candidate. Display-only telemetry never becomes the saved plan.
3. On completion and stop, the best verified plan is selected, not the last displayed candidate. A fresh optimization does not use a previous plan as its comparison baseline; continuation starts from the previous verified plan. Preserve the existing fresh-run delta suppression.
4. New projects, existing project activation, switching, reload, persistence and isolation are preserved, including empty projects.

### Acceptance evidence

- Real browser: 63 distinct intermediate candidates, all 63 matched displayed KPIs; 48 worse-than-best candidates displayed; terminal rank matched best observed rank.
- Worker and bridge: all 120 KPI priority permutations passed.
- Real project browser: existing project opened, new empty project created/opened, reopening/reload and data isolation verified; authentication and cross-origin checks passed.
- Separate historical order-volume smoke workflow could not run its browser test because Playwright does not support Chromium on its selected Ubuntu 26.04 runner; this does not establish an order-volume regression and is not included in the above passing checks.

### Preservation and recovery

The private source archive is the actual server-side code rollback reference; the Git branch pins the associated release scripts and history. Before restoring, verify the archive digest and per-file manifest, compare the live deployment layout, preserve current user data, and perform guarded tests and health checks. Do not overwrite this frozen archive. Do not use any former Railway deployment as the current rollback mechanism. This is a source-only baseline on the same OVH host, not an off-site disaster-recovery backup, database snapshot, environment/secrets backup, or complete infrastructure image. No user projects or live database state were changed or copied. Future work must preserve the accepted behavior and use a separate rollback checkpoint.

---

## Historical etalons — not the active source pointer

## Current user-approved live code: LiftOrbit, 15 October 2026

**Production reference confirmed by user after the post-login blank-screen correction.** This supersedes the *code* pointer below; historical snapshots remain preserved.

- **Pinned code commit:** `31f017538dddaff9b61d5a866a6b651de5921eb7`.
- **Exact frozen source:** [`etalon/production-2026-10-15-liftorbit-postlogin-fixed`](https://github.com/Belkazl/production-planner-ai/tree/etalon/production-2026-10-15-liftorbit-postlogin-fixed).
- **Successful Railway deployment:** `a93ad7a6-c150-44cb-836b-d292eeb0979e` (service `prodplan-auth-integration-qa` in Railway, actual LiftOrbit production planner).
- **Live planner:** https://production-planner-gateway-v2-production.up.railway.app/
- **Landing etalon (separate service, unchanged):** [`release/liftorbit-etalon-2026-10-15-landing`](https://github.com/Belkazl/production-planner-ai/tree/release/liftorbit-etalon-2026-10-15-landing) at commit `81234b134d6b4e927ea53217062d3fcbb952ab11`.
- **Full acceptance, source, test and recovery record:** [PRODUCTION_ETALON_2026-10-15_LIFTORBIT_POSTLOGIN.md](./PRODUCTION_ETALON_2026-10-15_LIFTORBIT_POSTLOGIN.md).

**Important data note:** This newly approved LiftOrbit *code* snapshot did **not** make a new PostgreSQL or browser-data snapshot. The last recorded separate database snapshot is still `production-2026-10-15-ceramic-materials-v1`; it is historical and must not overwrite newer live projects. Preserve live data when deploying/recovering the pinned source. The earlier `release/liftorbit-etalon-2026-10-15-planner` (commit `6370d817...`) predates the authenticated white-screen fix and is **not** the current accepted etalon.

## Earlier production etalons (historical records, not the active source pointer)

## Live working update after the approved snapshot

**15 October 2026:** English UI completion has now been deployed to the live site at commit `ca03b6129d704f155e4007839c6af17eb9123f57` (Railway deployment `eb661751-8cf9-4c08-8f5c-4a7a9f5f644b`, **SUCCESS**). It passed independent protected and production-anonymous browser checks.

**The last user-approved rollback etalon remains the materials snapshot below** (code `1a6d4ae9ffb6978e064830c0aafd3ec92bb3422c`, Postgres snapshot `production-2026-10-15-ceramic-materials-v1`). The new live language-only patch has **not yet been explicitly accepted as a new etalon**. See the [production UI translation audit release record](./PRODUCTION_UI_TRANSLATION_AUDIT_2026-10-15.md).

**Current user-approved production baseline: 15 October 2026 — Ceramic demo materials (with English default and Russian switch).**

- **Production application source:** `1a6d4ae9ffb6978e064830c0aafd3ec92bb3422c`.
- **Pinned source-code branch:** [`etalon/production-2026-10-15-ceramic-materials`](https://github.com/Belkazl/production-planner-ai/tree/etalon/production-2026-10-15-ceramic-materials).
- **Live site:** https://production-planner-gateway-v2-production.up.railway.app/
- **Railway deployment:** `d9f17da8-0979-4d2c-a7b8-f742ffbf4be7` — **SUCCESS**.
- **Exact production project-data snapshot:** `pp_production_etalon_snapshots` row `production-2026-10-15-ceramic-materials-v1`.
- **Data snapshot SHA-256:** `27b200c93c39eb2f7830c82171e2d9dbb1d169ea70dfcb7307eb95aacef79d99`.
- **Snapshot created:** `2026-10-15T05:48:31.820Z`.
- **Verified project:** «Керамика» revision 52, 12 orders, 6 materials, 6 consumption rules, 8 setup rules, **6 saved plans**, an existing current plan.
- **Unchanged application code:** Same deployed source commit as 14 October 2026; this newer etalon captures the **additional data state** approved by the user.

See the [complete release and recovery record](./PRODUCTION_ETALON_2026-10-15_CERAMIC_MATERIALS.md).

## Preservation and recovery

The `etalon/` branch freezes the deployed **source code**. The PostgreSQL snapshot table freezes the project's **stored models and plans**. These are two separate artifacts: a Git branch by itself does **not** back up active production data.

The snapshot is inside production Postgres, not an independent off-site database backup. Retain past etalons, never rewrite snapshots, and do not overwrite newer customer changes during recovery. Future development and optimization adjustments should be made in separate branches with regression and visual checks.

## Earlier baselines

- [14 October 2026 — Initial English-default/Russian-switch production etalon](./PRODUCTION_ETALON_2026-10-14_LANGUAGES.md).
- [14 October 2026 — Ceramic materials added, previous state backed up](./PRODUCTION_CERAMIC_MATERIALS_2026-10-14.md).
- [13 October 2026 — Protected Documents and restart optimization](https://github.com/Belkazl/production-planner-ai/tree/etalon/production-2026-10-13-documents-and-fresh-optimizer).
