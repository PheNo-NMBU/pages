# PheNo tools

Small browser tools, served by GitHub Pages from the `main` branch, root folder.
Each tool lives in its own folder and uses only relative links, so it also runs from any other address.

| Tool | Folder | What it does |
|---|---|---|
| MGIS2X Manager | [`mgis2x/`](mgis2x/) | Open a MiniGIS `.mgis2x` project, pick layers, export KML for Google My Maps or GeoJSON |

## Rules for this repo

- No build step: what is in the folder is what is served.
- Workflow actions must be pinned to a full commit id (organisation rule); keep the version as a comment.
- Never commit real project files, real data or personal names. Samples and tests use invented names.
- Each tool has unit tests and browser checks; both run on every push (`.github/workflows/`).

## Queued

- **Field plot planner** with a map view (vector layers on and off, the user's own orthomosaics as base layers).
  Not started. First step when it starts: send the stack, what is kept and dropped from the source specs,
  what does not fit, and a draft spec for the map view; then wait for the go.
  Decided for orthomosaics:
  - The user's files are not cloud-optimised; the planner converts them itself.
  - A converted image is kept and reused when the same file is loaded again.
  - An added image stays in the app's list until the user removes it there.
  - The original file on disk is never changed or overwritten.
