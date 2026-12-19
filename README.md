# PheNo tools

Small browser tools, served by GitHub Pages from the `main` branch, root folder.
Each tool lives in its own folder and uses only relative links, so it also runs from any other address.

| Tool | Open it | Folder | What it does |
|---|---|---|---|
| Start page | <https://pheno-nmbu.github.io/pages/> | [`index.html`](index.html) | The list of tools |
| MGIS2X Manager | <https://pheno-nmbu.github.io/pages/mgis2x/> | [`mgis2x/`](mgis2x/) | Open a MiniGIS `.mgis2x` project, pick layers, export KML for Google My Maps or GeoJSON, or send it to the planner with *On map* |
| MGIS2X Manager, one file | <https://pheno-nmbu.github.io/pages/mgis2x/mgis2x-offline.html> | [`mgis2x/`](mgis2x/) | The same tool as a single file to save and open without a network |
| Field Trial Planner | <https://pheno-nmbu.github.io/pages/planner/> | [`planner/`](planner/) | Field layers, trials and your own orthomosaics on one map, grouped by season: build and place trials, export for MiniGIS, Google My Maps and field machines (uses modules of `mgis2x/`) |
| Field Trial Planner guide | <https://pheno-nmbu.github.io/pages/planner/guide.html> | [`planner/guide.html`](planner/guide.html) | A short guide to the planner for people who know MiniGIS: build a trial, place it, export for the tractor, set out and check |
| Field Trial Planner, test version | <https://pheno-nmbu.github.io/pages/planner-next/> | [`planner-next/`](planner-next/) | The redesigned planner, for review before it replaces `planner/`. Same data as the planner in the same browser; see its README |

Each folder has its own README with what the tool does, what was checked and what was not: [`mgis2x/README.md`](mgis2x/README.md), [`planner/README.md`](planner/README.md), [`planner-next/README.md`](planner-next/README.md).

## Rules for this repo

- No build step: what is in the folder is what is served.
- Workflow actions must be pinned to a full commit id (organisation rule); keep the version as a comment.
- Never commit real project files, real data or personal names. Samples and tests use invented names.
- Each tool has unit tests and browser checks; both run on every push (`.github/workflows/`).
