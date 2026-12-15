# MGIS2X Manager (web)

Open a MiniGIS project (`.mgis2x`) in the browser, list and filter its layers, and export:

- **Plots**: one KML per field with every plot polygon (one Google My Maps layer per file).
- **Field outlines**: one KML with one polygon per field, built from the field's corners and named after its layer.
- **GeoJSON**: one file per layer, in longitude / latitude.

The **On map** button in the top bar shows the open project in the Field Trial Planner (`../planner/`) as a season. It is not offered in the offline copy, which has no planner beside it.

AB lines and other line layers never go to KML. The project file is read on the device; nothing is uploaded.
This is the web interface of MGIS2X Manager; the desktop app stays.

## Run it

| Where | How |
|---|---|
| Online | Open the Pages address of this repo, folder `mgis2x/`. After one visit it also opens with no connection. |
| From disk, no internet | Open `mgis2x-offline.html` (one file; double-click). Also offered under Settings as "Save an offline copy". |
| Local server | In this folder: `python -m http.server 8000`, then open `http://localhost:8000/`. |

Opening `index.html` straight from disk does not work: browsers do not load script modules from `file://`. Use the offline copy.

## Layout

| Path | What |
|---|---|
| `pbwire.js`, `reader.js` | Read the project format (one Protocol Buffers message) |
| `utm.js` | UTM (ETRS89 / WGS 84) to longitude / latitude |
| `groups.js`, `view.js` | Field groups; search, filters, sort |
| `outline.js`, `kml.js`, `exporter.js`, `zip.js` | Field outlines, KML, export files, zip |
| `sample.js` | An invented project, as real file bytes (sample button and tests) |
| `handoff.js` | Passes the open project to the Field Trial Planner (`On map`) |
| `ui/` | The page: one state store (`store.js`), `app.js`, sheets, gestures, preview |
| `sw.js`, `manifest.json` | Offline use and install |
| `tests/` | Unit tests: `node --test tests/*.mjs` |
| `dev/checks/` | Browser checks at phone, tablet and desktop size |
| `dev/build-offline.mjs` | Builds `mgis2x-offline.html` |

## Before every push

```
node --test tests/*.mjs
node dev/build-offline.mjs
for f in dev/checks/check_*.py; do python $f || break; done
```

The checks need Python with Playwright and Chrome or Chromium (`CHROME=/path/to/chrome` to choose one).
Screenshots go to the temp folder `mgis2x-shots` (or `SHOTS=...`); look at them.

When a file is added, list it in `FILES` in `sw.js`, and raise `CACHE` there when files are removed or renamed.
One name per `export` line: the offline builder reads them that way and stops if it cannot.

## Limits

- Coordinate systems: UTM zones (EPSG 258xx, 326xx, 327xx) and 4326 / 4258. Others must be exported with the desktop app.
- Read-only: it does not change or write `.mgis2x` files.
- Checked with an invented project only; not yet with real projects, a real phone, or an import into My Maps.
