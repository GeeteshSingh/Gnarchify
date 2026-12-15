# Workspace hierarchy, Advanced grouping and route-identity captures — 2026-12-15

Host: `opstree-Latitude-3410` (8 vCPU, 15.7 GiB RAM), Linux x86_64, Node 22.23.1,
Python 3.12 (`~/.capy/work/venvs/livelens`), headless Chrome. Branch `GNAR-43-workspace`
from `main` at `3062d13`. Zero cost, no new dependency.

## Commands actually run

```sh
cd frontend && npm test            # 140 pass, 0 fail (was 136 + 4 new nav-grouping tests)
cd frontend && npx tsc --noEmit    # clean
cd frontend && npm run build       # tsc + vite build clean
SCREENSHOT_DIR=~/.capy/work/gnar43/shots bash frontend/scripts/run-hierarchy-harness.sh  # exit 0
```

## What the hierarchy harness proves

- **Route identity.** Every capture asserts `#root.dataset.route` (and `<html>`) equals the
  expected route and that the page has exactly one non-empty `<h1>`. The run `assert`s that no two
  captures are byte-identical and that no two captures share a route id; the landing/workspace
  identity bug from the previous pack fails this check by construction.
- **First viewport at 1440×900.** The three priority items are inside the fold and in order
  now → attention → action. Measured rectangles (CSS px):
  `now {top:218,bottom:387}`, `attention {top:218,bottom:387}`, `action {top:218,bottom:387}`;
  viewport height 900. Both the records-in-last-interval value and the single primary action exist.
- **Empty state honest.** Seeded `idle`, the same three items render; the interval reads
  "Not measured" (not a zero), the attention card says nothing is configured, and the primary
  action is "Add a source". Variant is `idle`.
- **Keyboard through the rail.** Collapsed Advanced is skipped by Tab: order is
  Playground → Overview → Sources → Data Journey → Explore Data → Alerts → Recorded Runs →
  Advanced. Expanding Advanced persists `localStorage['livelens.rail.advanced']='open'` and
  survives navigation.
- **Coverage.** 13 routes captured populated in light/dark at 1440 and 390 (52 images) plus the
  empty Overview in light/dark at 1440/390 (4 images); every route has 0 axe violations,
  0 painted-contrast failures, and no horizontal overflow at 390.

Transcript: `evidence/workspace_hierarchy_2026-12-15/hierarchy-transcript.json`.
Raw harness output: `evidence/workspace_hierarchy_2026-12-15/harness.log`.
Captures: `evidence/workspace_hierarchy_2026-12-15/pack/` (56 PNGs).

## Hierarchy applied

- Primary rail, in order: **Overview** (`#home`), **Sources**, **Data Journey** (`#pipeline`,
  renamed in navigation only), **Explore Data** (`#explore`), **Alerts**, **Recorded Runs**.
- **Advanced** group, collapsed by default and remembering its state: Quarantine, Data quality,
  Consumer & recovery. Inbound links: Overview → Rejected records / Data quality;
  Activity & analytics → Quarantine / Data quality / Consumer & recovery;
  Data Journey → Consumer & recovery / Data quality.
- The former analytics Overview screen is kept, reachable from the new Overview
  ("Activity and analytics detail"); it is not a primary rail item.
- Overview pushes long narrative and per-component detail into disclosure; Explore Data puts
  filters and records first, moves schema into a collapsible panel, and reduces the tier
  explanation to one line with the full text on demand.

## Limitations

- Contrast probe measures painted text pairs; it cannot see contrast inside `<canvas>` (none used).
- Recorded Runs was captured in its honest "artifacts not published" state (no demo artifacts on
  this host); the screen still identifies as `data-route="replay"` with its own `<h1>`.
- `npm run dev` on this host hit `EMFILE` from exhausted inotify instances (other processes), so the
  harness serves the `vite build` output through `vite preview`, which now mirrors the dev proxy.
