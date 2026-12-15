# Field planner (web): map view

Field layers and the user's own orthomosaics on one map, grouped by season. Runs in the browser; files are read on the device.

**New to the planner?** Read the [short guide for MiniGIS users](guide.html) ([online](https://pheno-nmbu.github.io/pages/planner/guide.html)): one trial from plan to field, in plain words. `guide.html` and the pictures in `guide/` are the guide; keep it in step when a button is renamed.

Built so far: the map view, the trial builder, and placing a trial by typed position and by turning around a corner. The WINTERSTEIGER and Trimble files follow what MiniGIS writes but have not been tried on a machine.

## What it does

- **Layers:** MiniGIS projects (`.mgis2x`), GeoJSON, shapefiles, KML, KMZ and GPX. A shapefile is picked as its `.shp` together with the `.dbf` (the table) and `.prj` (the coordinate system), or as a zip of them; a zip may hold several layers. Without a `.prj`, longitude and latitude are recognised and anything else is asked. Holes in polygons are left out. GPX waypoints become points, tracks and routes become lines. A project becomes one season; its plots are grouped with their AB lines. A project open in MGIS2X Manager arrives with its *On map* button (the file waits in a small browser database for the moment between the two pages and is removed when taken).
- **Seasons:** one switch per season, per layer type (plots, lines, AB lines, points, labels) and per field. Create, rename, reorder, remove; move fields between seasons.
- **Style per season:** one colour or separate colours for plots, lines and points; fill on or off with opacity; widths, point shape, label text and size.
- **Labels and kinds of plot:** a trial's menu opens *Labels and kinds of plot*: tap a plot to set its label, its kind (research, border, other; border and other plots are drawn with lines across) or to take it out; the outer plots become border plots in one step. A polygon of an added layer can be made the field outline; a trial then says which plots lie outside it and can be cut on it. The sheet and the position sheet list problems: plots outside the outline, overlap with another trial, labels used twice.
- **Colour by a value:** a season's colours can follow the kind of plot or any column (variety, treatment, yield). Up to eight values get a colour each, always in the same order; a column of many numbers is drawn in five steps of blue. A legend on the map names the colours.
- **Export page:** *Export* in a season's or a trial's menu opens one page: tick the fields, choose files (GeoJSON, KML, Shapefile, trial file) or a machine (WINTERSTEIGER, Trimble AgGPS), and choose field boundaries: none, of the ticked fields, or of every field of the season (a trial's boundary is its frame, another field's the rectangle around its plots; Trimble gets them as its Boundary file). A map on the page shows exactly the plots, lines and boundaries that will be written, and zooms and pans with wheel, pinch and drag. Several fields come as one zip with a folder per field (`seasonexport.js`). The preview lies on the same background as the main map. *What of each field* chooses plots, lines and AB lines, points and trial frames; KML holds all three kinds for a field that came from a file. For a machine, a field that came from a file is written as it is (plots, and for the Trimble display its lines); only the TMX-2050 layout needs a trial made here.
- **Export:** a trial's menu saves its plots as GeoJSON in UTM metres (the file names its zone), GeoJSON in longitude and latitude, KML, or a Shapefile; several kinds come as one zip. A fifth kind, the *trial file for MiniGIS* (`.trial.json`, schema `pheno-trial-file`), holds the whole plots with the columns MiniGIS gives a plot, the guidance lines with their codes, the design and the placement record; MGIS2X Manager on the PC writes it into a copy of a MiniGIS project. Plots can be trimmed on each side (the summary says what comes out), and the frame around the trial and the guidance lines can come along. Every plot carries `id`, `plot_id`, `plot_number`, `plot_row`, `plot_col`, `block`, `category`, `label`, `trial`, `method` and the columns of the plot data.
- **Files for a machine:** a trial's menu writes the zip a WINTERSTEIGER plot seeder reads (plots in longitude and latitude with ROW, COL, NAME and the plot data; one trial or all of a season), or the AgGPS folder of a Trimble display (client, farm, field; plots with codes 2100 and 2110 in every second column, guidance lines with their codes, and on request plot outlines as lines, swaths, a point in the first plot, the trial's frame as boundary, or one area per machine pass for a TMX-2050).
- **Search and ticking:** the layer list has a search box (every word must be in the field's name, its category or its season; `-word` leaves out). While a search or a category chip is on, or after *Select*, fields have tick boxes; *Tick all shown* ticks what the list shows, and *Actions* does one thing for all ticked fields: export, set the category, show, hide, move, copy, remove. The words are looked for in a field's name, the names of its layers and its category, never in the season's name, so a year typed in the box does not bring up a whole season. Every layer has a tick box, and the box on a season ticks all its layers; the actions for the ticked layers appear as soon as one is ticked. A click on a season's name zooms to it and opens it; its colour square opens colours and labels. A season's menu shows or hides every layer in it; *Hide all* above the groups outside seasons hides those groups. A layer's menu has export and rename. A right click on a row opens its menu, a right click on a shape on the map opens the menu of its layer, and a tap on a shape marks its layer in the list. *Names only* shortens the list of images.
- **Order and names:** *Order* above the seasons sorts them by name (numbers count as numbers) and locks or frees the order of all; a season's menu moves it, sorts its layers by name and locks it, and a layer's menu moves it up or down. Higher in the list is drawn on top: seasons first, then points over lines over plots, then the higher layer of a kind. A locked group is not moved or sorted, and neither are its layers. The ticked layers are renamed together (text before, text after, text replaced, with the new names shown first). A season's layer names go to a CSV file (`id, season, name, new_name, category`); fill `new_name` in a spreadsheet and read the file back. A row finds its layer by `id`, or by `name` when the id column is gone.
- **Drawing by hand:** *Draw* under *Not tied to a season*, *Draw an area, a line or a point* in the Add sheet, or *Draw a new layer here* in a group's menu (`drawing.js`, `ui/draw.js`). Tap the corners; points catch on corners and line ends. A line ends with a second tap on its last point, an area with a tap on its first corner, or press *Finish*; *Undo* and Escape take the last point away. The finished shape asks for its layer (a new one with a name and a group, or one of the same kind that is there) and for its name and the layer's columns. After that the layer stays open for adding: each new shape goes straight into it until *Done*. *Add shapes by hand* in a layer's menu and *Add more here* on a tapped shape open a layer the same way. Looking around, switching layers and styling keep it open; starting a trial, a guide line, an import or an export ends it. Areas of a layer drawn here can be deleted; plots from files cannot.
- **Layers that are here twice:** a file whose shapes are on the map already is asked about before it is added again (`duplicates.js`): skip it, or add it anyway. *Find layers that are here twice* in Settings lists every set of doubles: the same shapes under any name (every corner at the same place to the centimetre; labels, columns, the order of the shapes and the direction of lines do not count), and one name twice in a season. Each layer can be shown or removed, a set can be cleaned to one, and equal names can be numbered.
- **Backup and restore:** *Backup and restore* in the Add sheet and in Settings (`backup.js`, `ui/backup.js`). *Back up to a folder* writes `planner-backup.json` (seasons, groups, layers with their shapes and tables, styles, guide lines, the list of orthomosaics with opacity, visibility and order, the settings) and copies the picture files as they are into `images/` next to it. Carry the folder to the other computer and choose it under *Restore from a folder*; the pictures are then read from where they lie. Browsers that cannot write folders download the one file, and restore from the file together with the picture files. Keys of satellite sources are never written. A picture that is listed already is not added twice.
- **Inside a field, and the whole list:** a field with more than one layer has an arrow that opens them (plots, AB lines, labels); each has its own switch and opens its table. A tick box in the headings *Seasons* and *Not tied to a season* ticks every layer of that part, next to the tick box of each season. *Open all* and *Close all* open and close every season in the list. A long press with a finger opens the same menus as a right click, in the list and on the map.
- **Table of a layer:** *Table* in a layer's menu, or *Open in the table* on a tapped shape, docks a table under the map (`attrs.js`, `ui/table.js`): one row per shape, its label and every column. A click in a cell types into it; columns are added, renamed, filled and removed; ticked rows get one value together. A row's number marks the shape on the map and brings it into view. A column's menu shows it as the text of each shape or colours the layer by it; these belong to the layer and win over the season's setting until the season's menu takes them away again. A layer can have a colour of its own (its menu), and a season can hand every layer its own colour (colours and labels). Ticked lines or points go to another layer of the same kind in the same group, or to a new layer there, moved or copied; plots stay with their field. A trial's table is read only.
- **A tapped shape:** its sheet shows the label and every column (a click on a value changes it), its area and perimeter or its length, and what can be done with it: a colour of its own, the table at its row, and for lines and points moving or copying it to another layer of the same group, doing the same with *all alike* (every shape with the same value in a column you choose), and deleting it. The shape is marked on the map and its layer in the list.
- **Categories:** every field has a category (`layers.js`): plots, field boundaries, tractor AB lines, guide lines, sensors of the season, permanent sensors, permanent reference features, larger area boundaries, other, and categories of your own with a name and a colour. A field outside *Plots* is drawn in its category's colour, so the kinds of layer in a season can be told apart; chips above the list narrow it to categories.
- **Not tied to a season:** groups for what stays from year to year sit in their own part of the list and work like seasons.
- **Names follow the season:** moving or copying to a season with another year offers the name with that year (`26 North barley` to `27 North barley`, `Oats 2026` to `Oats 2027`); several fields are renamed in one step if you agree.
- **Outlines for Google My Maps:** on the export page, KML with boundaries of the ticked fields and *Only the boundaries* gives one outline per field; without it the plots are written. Fields ticked across seasons are exported as one set.
- **Copies:** a field's or a trial's menu has *Copy to a season* (the same season, another one or a new one); a season's menu copies all its fields at once. A copy lies on the same place; a copied trial is a new open trial with the same design, placement and plot data and a history of its own.
- **Anchor corner:** a trial is held by one corner (its menu names it and changes it without moving the trial). When the design changes, that corner stays where it is and the trial grows or shrinks away from it.
- **Groups of guide lines:** a line's menu puts it in a group; a group has one switch that hides or shows its lines (hidden lines catch nothing and cannot be tapped), and a menu to rename it, dissolve it or delete it with its lines. A parallel or right-angle line joins the group of the line it was made from.
- **Lines from the tractor:** *Add* takes a zip of a Trimble display's `AgGPS` folder, or the `Swaths` / `LineFeature` shapefiles of one field (`tractor.js`). Each field's lines become a group of guide lines named `Tractor: <field>`, so a trial can be laid along the lines the machine drives. A curved line is shown straight from its first to its last point, and the message says so. Not yet tried with files made by a display; the layout is the one MiniGIS writes.
- **Does it suit the machine:** a trial's menu checks it against a machine (`machinefit.js`): plot widths against the working width and its sections, the ways between rows and the plot length against the distance the machine needs to lift and lower, and the headlands at both ends against the turning radius, measured to the marked field outline. The findings are advice and stop nothing.
- **Fill the field:** a trial's menu sets its rows and columns to the largest grid of its design that fits inside the marked field outline (`fillfield.js`), keeping a headland free and staying clear of layers in the category *Permanent features*. The direction is kept, or taken from the field's longest side. One free rectangle is filled: an L-shaped field is not filled around the corner.
- **Setting out with GPS:** a trial's menu walks you to a corner of the trial or to the nearest plot corner (`stakeout.js`): distance, direction, and what the reported accuracy is good for. The app reads the position the device gives; a phone alone is metres off, so plot corners need a receiver with RTK correction that feeds the phone's position. Tried with made-up positions only, never in a field.
- **After sowing:** a trial's menu compares it with a drone picture taken after the plants came up (`emergence.js`). Green (excess green, 2g - r - b) is counted inside each planned plot; plots with less than half of the middle value are named as thin; the plan is slid 1 m each way in steps of 0.1 m to see whether the sown plots lie beside it. The values can be kept as the column `GREEN_PCT`. When the sowing lies beside the plan, one button slides the trial onto the sown plots (it is not turned; undo brings it back). The picture's stored copy is only read. Tried on made-up pictures only, not on a real flight.
- **Guide lines:** *Draw a line* takes two taps; a point near a plot corner or a line end catches it. A line's menu adds a parallel line at a typed distance and a line at a right angle, turns its direction around, renames and deletes. Guide lines are kept with the workspace. Every line has a switch of its own, *Hide all* switches all of them, and a line or a whole group gets a colour from its menu.
- **Trials along lines:** in a trial's position sheet, *Along one line* lays an edge of the trial on a tapped line (a guide line, or a line or AB line of any field), with the edge, the side, the start and a distance to choose; *Into the corner of two lines* puts a corner where two lines meet. While a trial is dragged, a corner that comes near a corner or line end goes onto it.
- **Trials:** *New trial* opens the builder: starter designs and your own, a live drawing with plot numbers, rows and columns, sizes as one number or a repeating sequence (`8 4`), blocks, numbering rule, machine, maintenance lines, spray lane. The drawing fills its box and zooms and pans (wheel, pinch, drag, or the buttons). *Plot data* takes cells pasted from a spreadsheet, a table with `row` and `column` in its header (a plan saved as CSV, a FielDHub field book), a Schlingmann, Haldrup, piaf or WINTERSTEIGER file, or a layout of your own; it sets the rows and columns, labels the plots, leaves out places without a plot, and uses the sizes the file gives. *Place on the map* puts it in a season as a field. Its menu has position (east, north, bearing, for any corner; turn around that corner; on the map a frame to drag: inside moves, a corner turns around the marked corner, a tap on a corner marks it; arrow keys move 1 m and comma and full stop turn 1°, Alt for 0.1 and Shift for 10; Escape gives up a drag and *Cancel changes* goes back to where the trial was), change of design, history with every version, undo and redo, final mark, and a bin. A trial is stored as numbers (method `trial/1`); its plots are worked out from them.
- **Satellite imagery:** Settings has a slot for one source (`satellite.js`): Esri World Imagery (no key), MapTiler Satellite or Sentinel Hub (Sentinel-2 over WMS) with a key, or any tile address or WMS service of your own with `{key}` where the key goes. A complete source appears among the backgrounds. The choice and the key are kept in this browser only, never in a workspace file. Tried with stand-in tiles only; no source has been tried with a real key.
- **Orthomosaics:** 8-bit GeoTIFF or BigTIFF (grey, RGB, RGBA; none, LZW, Deflate, PackBits, JPEG; strips or tiles), shown at full resolution. The picture is read straight from the user's own file, block by block as the map needs it, so what is on the screen is the file's own pixels: nothing is converted, reduced or packed again. Only the small levels for looking from far away are made, once, and kept in the browser, and only when the file does not carry them itself (overviews). An entry stays in the list until removed, and the original is only read. How the file is found on a later visit:
  - Chrome and Edge on a computer remember where a picked or dropped file is. The browser may ask before it reads the file again (*Allow*).
  - Elsewhere the entry asks for its file (*Choose the file*); it is recognised and shown at once, nothing is made again.
  - *Keep a copy in this browser* in an image's menu stores the file byte for byte, so it opens by itself everywhere. It takes the file's size.
- **Order of the images:** the image at the top of the list is drawn over the others. *Sort* puts the list in order of name (numbers and dates in a name in their natural order) or of when the images were added. An image is moved by dragging its handle (finger, pen or mouse; the list rolls on at its edges), with the arrow keys, Home and End on the handle, or with *Move* in its menu. A move is said aloud to a screen reader.
- **Background:** Kartverket topographic or greyscale, OpenStreetMap, or none (`config.json`). With none, nothing is requested from the internet.
- **Workspace file:** seasons, fields and styles as one JSON file, to keep or to move to another device. Images are not in it.

## Run it

Online at the Pages address of this repo, folder `planner/`. After one visit it opens with no connection.
Locally: in the repo root, `python -m http.server 8000`, then open `http://localhost:8000/planner/`.
It cannot run from a file on disk: what is kept for images needs the browser's private storage, which a page opened from disk does not get.

## Layout

| Path | What |
|---|---|
| `tiff.js` | Reads TIFF headers, position, the overviews inside a file, and one block at a time |
| `blocks.js` | Any rectangle of a picture in a TIFF as RGBA, from the blocks it touches; neighbouring blocks in one read; decoded blocks kept up to a limit |
| `pyramid.js` | Levels of an image (from the file, or made), their ground resolution, and the streaming reducer |
| `tiles.worker.js` | Cuts map tiles out of the user's file at full resolution, in a few background workers |
| `prepare.worker.js` | Makes the small levels a file lacks (decoding in parallel helpers), and the exact copy on request |
| `imagestore.js`, `db.js` | Image catalogue, what is kept per image, finding the file again, the order of the list; saved workspace |
| `ui/images.js` | Adding images, the list with sorting and dragging, the image menu |
| `model.js` | Seasons, fields, styles, workspace file (pure) |
| `importers.js` | GeoJSON and KML to plain features |
| `trial/design.js` | A trial design to plots, guidance lines, maintenance lines and spray lane; sizes as text; design files. Same rules as MGIS2X Manager's experiment builder |
| `trial/place.js` | Place by a corner, pivot on a corner, align to one or two lines |
| `trial/record.js` | A stored trial: design with blocks and numbering, the placement record in whole millimetres and micro-degrees (method `trial/1`), ground or grid metres, plot data, inset, problems shown |
| `trial/import.js` | Plot data from pasted cells or a delimited file, in the layouts MiniGIS reads plus a found-by-header table |
| `trial/export.js` | A placed trial as GeoJSON, KML and Shapefile (with its own small Shapefile writer), inset on export, one zip |
| `trial/machines.js` | The WINTERSTEIGER zip and the Trimble AgGPS folder, laid out as MiniGIS writes them |
| `trial/form.js`, `trial/preview.js` | The builder's form to a design and back; the drawing (SVG) and the summary line |
| `colorby.js` | The colour scale for plots coloured by a value, and its legend (pure) |
| `guides.js`, `ui/guides.js` | Guide lines: add, parallel, right angle, nearest piece, snapping (pure); drawing, picking and the list |
| `trials.js` | Trials in the workspace: versions, undo, final mark, bin (pure) |
| `ui/trial.js` | Builder, position, history and bin sheets |
| `trial/starter.js` | Starter designs, written from MGIS2X Manager |
| `crs.js`, `mapview.js` | Coordinate systems and the map (OpenLayers) |
| `ui/app.js`, `planner.css` | The page |
| `vendor/` | OpenLayers 10.10.0 full build, unchanged, with its licence |
| `../mgis2x/` | Shared: project reader, UTM code, field grouping, sheets, store, base styles |
| `tests/`, `tests/fixtures/` | Unit tests and small test images (`dev/make-fixtures.py` writes them). `fixtures/trial-cases.json` is written by MGIS2X Manager's Python code and is the fixed table both versions must match |
| `dev/checks/` | Browser checks at phone, tablet and desktop size |
| `dev/bench.html` | Times getting an image ready and cutting full-resolution tiles from a file you pick |

## Before every push

```
node --test tests/*.mjs
for f in dev/checks/check_*.py; do python $f || break; done
```

The checks need Python with Playwright, Pillow, tifffile and numpy, and Chrome or Chromium. Look at the screenshots (temp folder `planner-shots`).
When a file is added, list it in `FILES` in `sw.js`; the offline check fails if one is missing.

## Measured

Headless Chrome on four CPU cores, no graphics card, invented pictures with the grain of a field (14 December 2026). "Ready" is from choosing the file until it is on the map: the time to make the small levels. "First screen" is a 1920 × 1080 window filled at one screen pixel per image pixel. Memory is the whole browser; the empty page takes about 0.4 GB.

| File | Ready | Kept in the browser | First screen at full resolution | Move one screen | Memory, getting ready | Memory, looking |
|---|---|---|---|---|---|---|
| 20,000 × 16,000, Deflate, tiles, 857 MB | 8 s | 15 MB | under 0.2 s | 0.1 to 0.2 s | 1.5 GB | 0.8 GB |
| 20,000 × 16,000, LZW, tiles, 1.1 GB | 10 s | 15 MB | under 0.2 s | 0.1 to 0.2 s | 1.1 GB | 0.7 GB |
| 20,000 × 16,000, JPEG, tiles, 98 MB | 6 s | 15 MB | under 0.2 s | 0.1 to 0.2 s | 1.1 GB | 0.8 GB |
| 20,000 × 16,000, LZW, strips of 32 rows, 1.1 GB | 9 s | 15 MB | 0.6 s | 0.5 s | 1.4 GB | 0.9 GB |
| 50,000 × 40,000, LZW, tiles, 6.8 GB | 47 s | 93 MB | under 0.2 s | 0.1 to 0.2 s | 2.1 GB | 0.8 GB |

Before this change the first file took 82 s and its reduced copy 152 MB.
A file that carries its own overviews needs nothing made: it is on the map as soon as its header is read (checked with a small file only).
A device with less memory gets fewer parallel helpers, which makes getting ready slower; how much was not measured.

## Limits and not checked

- Not checked: real orthomosaics, real background tiles (the checks use stand-in tiles), a real phone, Firefox, Safari.
- Not checked: the browser's own question before a remembered file is read again (the checks stand in for it), and a file on a network drive.
- Small levels made here are packed as JPEG, or WebP where the picture has see-through edges (quality 0.9); they are only drawn when the screen has fewer pixels than the image. From one screen pixel per two image pixels and closer, the file's own pixels are drawn.
- An image whose file has transparency in a separate mask (some JPEG-packed files) is drawn without the mask; a no-data colour or an alpha band is used.
- A file in strips is slower to move around in than a tiled one, because a strip runs across the whole picture.
- 16-bit, multispectral and index images are refused with a message. A `.tfw` file beside an image is not read.
- An image stored as one piece (a single strip) larger than 1 GB decoded is refused.
- ETRS89 and WGS 84 are drawn as equal; a mix shows a warning on the image.
- Background tiles are web-mercator tiles re-projected to the map's UTM zone, so map text is slightly soft.
- Seasons are reordered with Move up / Move down, not by dragging.
- Clearing the site data in the browser removes the list of images, what was kept for them, seasons and styles. The files themselves are never touched.
