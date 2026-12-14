# PheNo tools

Small browser tools, served by GitHub Pages from the `main` branch, root folder.
Each tool lives in its own folder and uses only relative links, so it also runs from any other address.

| Tool | Folder | What it does |
|---|---|---|
| MGIS2X Manager | [`mgis2x/`](mgis2x/) | Open a MiniGIS `.mgis2x` project, pick layers, export KML for Google My Maps or GeoJSON |
| Field planner | [`planner/`](planner/) | Field layers and your own orthomosaics on one map, grouped by season (uses modules of `mgis2x/`) |

## Rules for this repo

- No build step: what is in the folder is what is served.
- Workflow actions must be pinned to a full commit id (organisation rule); keep the version as a comment.
- Never commit real project files, real data or personal names. Samples and tests use invented names.
- Each tool has unit tests and browser checks; both run on every push (`.github/workflows/`).

## Queued

- **Field planner, placing trials** (Place, Label, Export on the planner's map): next. The map view is built.
- MGIS2X Manager web: an "Open on the map" button that hands the open project to the planner.
