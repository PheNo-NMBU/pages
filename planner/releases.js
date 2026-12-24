// What changed in each release, newest first, in words for the people who use the planner.
// The app's version and release time are read from the first entry, and "What is new" shows
// the entries a user has not seen yet.
//
// With every release: add one entry AT THE TOP. `date` is the time of the release (UTC, ISO 8601).
// `items` are one to four short sentences about what the user can now do, not about the code;
// `guide` is the anchor of the section in guide.html that says more ('' when there is none).
// Every sentence needs its Norwegian in lang/nb-releases.js.

import { locale } from '../mgis2x/i18n.js';

export const RELEASES = [
  { version: '0.104.0', date: '2026-12-24T21:30:00Z', items: [
    { text: 'Points catch from further away where little is around, and leave room where corners and lines lie close together.', guide: 'place' },
    { text: 'This holds for every tool that draws, measures or marks a point, with a finger and with a mouse.', guide: 'place' },
    { text: 'Follow an edge and you stay on it: a corner further along no longer pulls the point away.', guide: 'place' },
    { text: 'The point a trial turns around now catches on corners and lines too.', guide: 'place' },
  ] },
  { version: '0.103.1', date: '2026-12-24T19:20:00Z', items: [
    { text: "Changing from your own copy to the master no longer turns the map grey when you click a layer. The map always shows the master's own shapes.", guide: '' },
    { text: 'If one layer or picture cannot be drawn, the rest of the map still shows, and a message names it.', guide: '' },
  ] },
  { version: '0.103.0', date: '2026-12-24T19:15:00Z', items: [
    { text: 'Large trials are easy to read in the trial builder: plots stand apart, and rows and columns are numbered along the edges.', guide: '' },
    { text: 'Guidance lines are faint from afar and clear when you zoom in. Press lines or GCPs in the legend to hide them in the drawing.', guide: '' },
    { text: 'A long trial is drawn turned when that uses the space better. A button turns it back; the trial itself does not turn.', guide: '' },
  ] },
  { version: '0.102.0', date: '2026-12-24T17:45:00Z', items: [
    { text: 'The drawing in the trial builder shows the ground control points where they will lie, numbered, and follows the design.', guide: '' },
    { text: 'Each ground control point is drawn as a checkered 50 × 50 cm square, turned with the field, in the builder and on the map.', guide: '' },
    { text: 'The squares are only drawn: they are not in the layer, its table or any file you save.', guide: '' },
  ] },
  { version: '0.101.0', date: '2026-12-24T17:30:00Z', items: [
    { text: 'Switch a layer on in the list and it shows on the map: its season and its layer type (AB lines, points …) are switched on with it.', guide: 'tidy' },
    { text: 'A switch tells whether the layer is on the map. A ring around it: hidden by its season or its layer type. Press it to show the layer.', guide: 'tidy' },
  ] },
  { version: '0.100.0', date: '2026-12-24T16:30:00Z', items: [
    { text: 'Plan on a phone or tablet: open the master from the shared folder as a file, and send your changes back as a file.', guide: 'phone' },
    { text: 'An editor takes them into the master under Copies of colleagues. A layer changed in the master since then is marked first.', guide: 'phone' },
  ] },
  { version: '0.99.0', date: '2026-12-24T15:30:00Z', items: [
    { text: 'The planner and the guide are now in Norwegian too. Change with NO or EN in the top bar, or under Settings.', guide: '' },
    { text: 'Your choice goes along in your backup. A new browser starts in Norwegian; one already in use stays in English until you change it.', guide: '' },
    { text: 'Files for MiniGIS, the tractor and the seeder are the same in both languages.', guide: 'export' },
    { text: 'The pictures in the guide show the planner as it looks today.', guide: 'build' },
  ] },
  { version: '0.98.0', date: '2026-12-24T00:50:00Z', items: [
    { text: 'Open an imported MiniGIS field in the trial builder: its plots and AB lines become a design you can change.', guide: 'fromfield' },
    { text: 'You see first how closely the trial fits the field. The imported field stays as it is and is only switched off.', guide: 'fromfield' },
    { text: 'A plot label made of digits is only reported when it really is the number of another plot.', guide: 'data' },
  ] },
  { version: '0.97.1', date: '2026-12-24T00:20:00Z', items: [
    { text: 'The history says what was done to the shapes of a layer: moved, deleted, copied, cut, drawn, or which value was set.', guide: 'edit' },
  ] },
  { version: '0.97.0', date: '2026-12-23T23:45:00Z', items: [
    { text: 'Change the shapes of any layer, imported ones too: drag them, delete them, or move and copy them to another layer.', guide: 'edit' },
    { text: 'One layer at a time is open for changes, and only after you allow it. Done, or turning to other work, locks it again.', guide: 'edit' },
    { text: 'Select many shapes of a layer: Ctrl or Shift with a tap, Shift and drag a box, or tick rows. Table and map show the same selection.', guide: 'edit' },
    { text: 'A right click on a shape opens the menu of the selected shapes. In a read-only view nothing that changes a layer is offered.', guide: 'edit' },
  ] },
  { version: '0.96.0', date: '2026-12-21T23:30:00Z', items: [
    { text: 'Each satellite source keeps its own key: a Mapbox token no longer shows up under Copernicus, and back.', guide: 'satellite' },
    { text: 'Share a key with the team: it travels with the shared folder sealed with a team passphrase and is never shown.', guide: 'satellite' },
    { text: 'No black areas in Sentinel-2: Through time fills what a date missed from the newest earlier picture.', guide: 'satellite' },
    { text: 'No Copernicus logo over the pictures: the setup says where to untick Show logo; kept pictures can be fetched again.', guide: 'satellite' },
  ] },
  { version: '0.95.0', date: '2026-12-21T14:30:00Z', items: [
    { text: 'New source under Settings: Norge i bilder, Kartverket\'s aerial photos of Norway at about 10 to 25 cm, no account needed.', guide: 'satellite' },
    { text: 'Mapbox Satellite is a new source too: paste a public Mapbox access token and limit it to this site.', guide: 'satellite' },
    { text: 'Switching between sources no longer carries the layer name of one source over to the next.', guide: 'satellite' },
  ] },
  { version: '0.94.0', date: '2026-12-20T23:45:00Z', items: [
    { text: 'Keep the Sentinel-2 pictures of a farm: one picture per date for the seasons you choose, kept in this browser.', guide: 'satellite' },
    { text: 'Newer pictures are fetched each time the planner opens. A space limit per farm drops the cloudiest pictures first.', guide: 'satellite' },
    { text: 'Through time shows the kept pictures without a network, in true colour or NDVI.', guide: 'satellite' },
  ] },
  { version: '0.93.0', date: '2026-12-20T23:30:00Z', items: [
    { text: 'Copernicus Sentinel-2: Find pictures over the map works again. It asked in a way Copernicus no longer answers.', guide: 'satellite' },
    { text: 'List my layers reads the layers of your Copernicus configuration and picks the true colour one, so you do not have to look the name up.', guide: 'satellite' },
    { text: 'When Copernicus refuses, the planner shows what Copernicus said.', guide: 'satellite' },
  ] },
  { version: '0.92.0', date: '2026-12-20T22:00:00Z', items: [
    { text: 'Manage orthomosaics has Remove all doubles: one file listed twice keeps the entry that works and drops the other.', guide: '' },
    { text: 'A file listed twice by an older version is tidied by itself when the copy in the sync folder is on the map.', guide: '' },
  ] },
  { version: '0.91.0', date: '2026-12-20T06:00:00Z', items: [
    { text: 'While placing a trial, a green Start shows where the tractor begins, and a pink ring shows the point it turns around.', guide: 'place' },
    { text: 'Into the corner of two lines: choose which corner of the trial goes there, the start first. Sides of fields count as lines.', guide: 'place' },
    { text: 'Parallel, in place turns around the corner you choose. Exact shows the trial as it lies, with turns in two tidy rows.', guide: 'place' },
    { text: 'A new trial starts turned like the last one placed, and Exact offers the direction of every other trial.', guide: 'place' },
  ] },
  { version: '0.90.0', date: '2026-12-19T09:00:00Z', items: [
    { text: 'A new look: one set of sizes and colours, darker lines for sunlight, and buttons big enough for a finger.', guide: '' },
    { text: 'Tap a trial on the map: a bar shows Move, Design, Labels and Export. Measure opens distance, area and coordinates.', guide: 'place' },
    { text: 'The side panel has three tabs: Layers, Images and Map. Moving a trial has three: Move, Exact and Align.', guide: 'start' },
    { text: 'No question at the start: See a sample puts it on the map at once. Your name is asked at the first change.', guide: 'words' },
  ] },
  { version: '0.81.0', date: '2026-12-18T16:20:00Z', items: [
    { text: 'The top of the layer list always says how many layers are ticked, and each season or group with ticked layers says how many.', guide: '' },
  ] },
  { version: '0.80.0', date: '2026-12-18T15:00:00Z', items: [
    { text: 'A tick on a layer goes when a search or filter hides it, and ends with the search, so actions reach only the ticked layers you see.', guide: '' },
    { text: 'Layers you moved, copied, hid, showed or gave a category from the ticks are no longer ticked, so they do not ride along next time.', guide: '' },
    { text: 'The top of the layer list, with the search and the seasons heading, never scrolls away; the next sections stack under it.', guide: '' },
  ] },
  { version: '0.79.0', date: '2026-12-18T14:45:00Z', items: [
    { text: 'My images, Manage: each orthomosaic with where it is, whether it is in the sync folder, optimized and has a light version.', guide: '' },
    { text: 'Manage fixes what is missing in one tap: make small levels, add to the sync folder, choose the file, for one or for all.', guide: '' },
    { text: 'Manage also holds the choice between Full quality and Light for this browser.', guide: '' },
    { text: 'Fixed: a removed ortho no longer comes back from the sync folder, and one file is no longer listed twice. Manage shows doubles.', guide: '' },
  ] },
  { version: '0.77.0', date: '2026-12-18T14:40:00Z', items: [
    { text: 'The history of changes reads clearly: what was done, then the full name and the time on a line of their own.', guide: 'tidy' },
    { text: 'One action on many layers is one line in the history, such as 37 layers given another category; it opens to list them.', guide: 'tidy' },
  ] },
  { version: '0.74.0', date: '2026-12-18T14:00:00Z', items: [
    { text: 'Double click an ortho, on the map or in the list, to open its properties, as a double click opens a layer\'s table.', guide: '' },
    { text: 'Where is it shows the ortho\'s file name and sync-folder path with Copy buttons, to paste into Explorer\'s search.', guide: '' },
    { text: 'The table of a layer stays over the map, not the side bar, and closes when you turn to the side bar or the top bar.', guide: '' },
  ] },
  { version: '0.71.0', date: '2026-12-18T13:10:00Z', items: [
    { text: 'An ortho the browser cannot read now is no longer just "not copied": the save note says why and has Allow or Choose the file.', guide: '' },
    { text: 'Once allowed or chosen, the ortho is copied into the shared folder at once, so colleagues see it too.', guide: '' },
  ] },
  { version: '0.70.0', date: '2026-12-18T13:00:00Z', items: [
    { text: 'Renaming many layers: replace with or without case, whole words or a pattern; take characters off; change capitals and spaces.', guide: 'tidy' },
    { text: 'Give whole new names with a number, such as Plot {n}, or with the season or category, counted in list or name order.', guide: 'tidy' },
    { text: 'Every new name is shown first: type over one, untick one to leave it. Names that would be the same in a season are marked.', guide: 'tidy' },
    { text: 'A season\'s menu has Rename its layers… for all its layers at once, without ticking.', guide: 'tidy' },
  ] },
  { version: '0.69.0', date: '2026-12-18T12:45:00Z', items: [
    { text: 'Doubles are grouped by how they differ, each group in its own section; sets where only the season and file differ come first.', guide: '' },
    { text: 'Tick sets of doubles, or a whole group, and keep one of each or number their names in one go.', guide: '' },
    { text: 'Removing or keeping a double leaves the list where it was instead of jumping back to the top.', guide: '' },
  ] },
  { version: '0.68.0', date: '2026-12-18T10:30:00Z', items: [
    { text: 'Doubles show what is the same (green), what a copy may change: season, file (grey), the rest (orange), and say if nothing else differs.', guide: '' },
    { text: 'A click on a layer in the list zooms to it and flashes it twice. Nothing stays selected, and the list keeps its scroll.', guide: '' },
    { text: 'Headings stay in view in the list: the top with the search, each section, season, group and open package, until their rows have gone by.', guide: '' },
    { text: 'Groups not tied to a season have their own row of Plots, AB lines, Points and Labels, as the seasons have.', guide: '' },
  ] },
  { version: '0.67.0', date: '2026-12-18T10:00:00Z', items: [
    { text: 'Saving to the shared folder shows as a word beside the label at the top, not over the map. Tap it for the whole message.', guide: '' },
    { text: 'Progress while adding or copying orthomosaics stays in one message that updates, and at most four messages show at once.', guide: '' },
    { text: 'At the start you are asked for your name, so the history of changes says who changed what, and for your shared folder.', guide: 'tidy' },
    { text: 'Hold the middle mouse button to pan the map, also while drawing or measuring. Light or full orthos: at the start or in Settings.', guide: '' },
  ] },
  { version: '0.66.0', date: '2026-12-18T09:00:00Z', items: [
    { text: 'Each satellite source in Settings has step-by-step setup: making the account, getting the key or instance id, and where to paste it.', guide: 'satellite' },
  ] },
  { version: '0.65.0', date: '2026-12-18T08:30:00Z', items: [
    { text: 'An orthomosaic that is not cloud optimized opens at once: zoom in to see it, read straight from the file.', guide: '' },
    { text: 'Opening a workspace or a shared folder no longer makes small levels by itself: each such picture offers Make small levels.', guide: '' },
    { text: 'Small levels are made in the background, one picture at a time, while you keep working on the map.', guide: '' },
  ] },
  { version: '0.64.0', date: '2026-12-17T23:00:00Z', items: [
    { text: 'Sentinel-2 from Copernicus, free: find the pictures over your fields by date and cloud, and show one date or the clearest of a month.', guide: 'satellite' },
    { text: 'New satellite sources: a cloud-free Sentinel-2 picture of 2025 (no account) and Planet basemaps, with a list of your mosaics.', guide: 'satellite' },
    { text: 'Esri takes an access token. Google and Bing addresses are refused, and a pasted address with spaces around it now works.', guide: 'satellite' },
    { text: 'Through time (map button): slide along the dates of your orthomosaics and the Sentinel-2 pictures; your own switches come back after.', guide: 'satellite' },
  ] },
  { version: '0.63.0', date: '2026-12-17T22:30:00Z', items: [
    { text: 'Tap a polygon, then Use as a farm boundary: it is copied into the farm\'s own layer in the group Farms, to keep and edit apart.', guide: '' },
  ] },
  { version: '0.62.0', date: '2026-12-17T16:45:00Z', items: [
    { text: 'Tractors: keep a list in the trial builder; picking one fills in the machine and the way between rows.', guide: '' },
    { text: 'Farms: give a farm a boundary layer, and the machine export fills in the farm the fields lie in. You can still type another.', guide: '' },
    { text: 'Where am I (map button): your position, whether it is an RTK fix or plain GPS, and the plot you stand in.', guide: '' },
  ] },
  { version: '0.61.0', date: '2026-12-17T16:00:00Z', items: [
    { text: 'Copies of colleagues: only layers that are new or changed in the copy are offered; a changed one replaces the master\'s layer.', guide: '' },
    { text: 'Trial design: Ground control points around the plots, one outside each corner and more along long sides. Add them to a trial later too.', guide: '' },
    { text: 'Position of a trial: Parallel, in place turns it to run along a line or a side of a field without moving it.', guide: '' },
  ] },
  { version: '0.60.0', date: '2026-12-17T15:00:00Z', items: [
    { text: 'Viewing the master is read only: nothing changes until you start your own copy. In your copy, the master layers stay as they are.', guide: '' },
    { text: 'Editor password: editing the master asks for it. The first editor sets it; Editor password in the top label changes it.', guide: '' },
    { text: 'Edit the master says when a colleague is editing it at the same time.', guide: '' },
    { text: 'A new trial starts with the values you used last. An empty way, path, distance or run-in counts as 0.', guide: '' },
  ] },
  { version: '0.59.0', date: '2026-12-17T14:45:00Z', items: [
    { text: 'Fixed: in editor mode, table values, moved shapes, colours and categories are now saved into the master too.', guide: '' },
    { text: 'A change made while a save runs is saved right after it, and Unsaved stays until it is.', guide: '' },
  ] },
  { version: '0.58.0', date: '2026-12-17T14:30:00Z', items: [
    { text: 'Ticking rows in a table marks them on the map, and tapping shapes on the map picks their rows. Shift or Ctrl adds more.', guide: '' },
    { text: 'The table shows the middle, size and corners of the marked shape, with Copy and Copy the points.', guide: '' },
    { text: 'An Unsaved pill shows changes not yet saved anywhere; tap it to save. Closing the tab warns first.', guide: '' },
    { text: 'When a new version is out, a notice offers to save first and then reload. Messages move to the top while a sheet is open.', guide: '' },
  ] },
  { version: '0.57.0', date: '2026-12-17T13:00:00Z', items: [
    { text: 'Doubles and Side by side use the whole width on a phone and a wide window on a computer.', guide: '' },
  ] },
  { version: '0.56.0', date: '2026-12-17T12:30:00Z', items: [
    { text: 'How many plots fit: a rectangle from three taps, with plots lined up against either side.', guide: '' },
    { text: 'Measure marks stay after Done, points too; tap one for its numbers and Copy. Coordinates keep marking until Done.', guide: '' },
    { text: 'Menus show an icon and a bold title for each choice. Turning a layer on shows its hidden season too.', guide: '' },
    { text: 'My images: icon buttons for every grouping, short names with icon tags, and Clear for pictures not here.', guide: '' },
  ] },
  { version: '0.55.0', date: '2026-12-17T10:00:00Z', items: [
    { text: 'Each ortho says Sync folder or This browser only. Add to the sync folder copies the full .tif and its light version.', guide: '' },
    { text: 'Layer names on the map: a toggle in the layer list. Click a name to select the layer, double click for its menu.', guide: '' },
    { text: 'Doubles: pick the seasons, read the rules, and Compare a set alone on the map with its tables side by side.', guide: '' },
    { text: 'Start my own copy, from the label at the top, makes a copy of your own in a shared folder for planning.', guide: '' },
  ] },
  { version: '0.54.0', date: '2026-12-17T09:00:00Z', items: [
    { text: 'Choosing an ortho again matches it by name, size and content. A new file date after syncing no longer makes it a different file.', guide: '' },
    { text: 'Adding the full .tif of a light ortho turns it into the full one in place. The shared folder then gets the .tif too.', guide: '' },
  ] },
  { version: '0.53.0', date: '2026-12-16T16:00:00Z', items: [
    { text: 'Soft grey: a calm middle theme between Day and Night, easier on the eyes in long sessions. Pick it in Settings.', guide: 'tidy' },
  ] },
  { version: '0.52.0', date: '2026-12-16T15:30:00Z', items: [
    { text: 'A label at the top says where your work is saved: this browser, your own copy, or the master that everyone sees.', guide: '' },
    { text: 'View mode keeps the master safe: your changes go to a copy of your own. Editor mode changes the master; editors take layers from copies.', guide: '' },
    { text: 'After a reload one tap reconnects every orthomosaic from the folder. Search everything, only shown layers, or one season.', guide: '' },
    { text: 'On import only an exact copy is called a duplicate. Sort a season\'s layers from its menu, also on a right click.', guide: '' },
  ] },
  { version: '0.51.0', date: '2026-12-16T15:00:00Z', items: [
    { text: 'The list of orthomosaics is compact: one line each. Opacity and details are in the menu, or under More.', guide: '' },
    { text: 'Group the orthomosaics by Year, by Area (the ground they cover, named after the field), or as one list.', guide: '' },
    { text: 'The date, place and field of the orthomosaic under the pointer show at the bottom of the map.', guide: '' },
    { text: 'Earlier versions also keep the last one of each day for 90 days.', guide: '' },
  ] },
  { version: '0.50.0', date: '2026-12-16T14:30:00Z', items: [
    { text: 'A progress card shows each step and picture while a backup or shared folder is restored.', guide: '' },
    { text: 'Earlier versions of a shared folder: dated copies, with who saved each. Put one back with a tap.', guide: '' },
    { text: 'Keep mine no longer loses a colleague\'s version: it is kept among the earlier versions.', guide: '' },
    { text: 'Where is it? in an orthomosaic\'s menu tells the folder and file it is read from.', guide: '' },
  ] },
  { version: '0.49.0', date: '2026-12-16T14:00:00Z', items: [
    { text: 'Full or light orthomosaics per computer, in Backup and restore. Light shows half resolution and never opens the .tif files.', guide: '' },
    { text: 'A light .zip leaves the .tif files out. "Use full quality" in a picture\'s menu brings one back to full resolution.', guide: '' },
    { text: 'Plots, lines, AB lines, points and labels are now one row of switches for all seasons together.', guide: '' },
  ] },
  { version: '0.48.0', date: '2026-12-16T13:30:00Z', items: [
    { text: 'Distance, area and coordinates have their own buttons on the map. A tap turns one on, another tap turns it off.', guide: 'place' },
    { text: 'The colour legend folds: the whole legend from its head, or one field by its name.', guide: '' },
    { text: 'Restore from a folder works in every browser, Brave too. Pictures still syncing into the folder are taken once they arrive.', guide: '' },
  ] },
  { version: '0.47.0', date: '2026-12-16T12:45:00Z', items: [
    { text: 'Save the workspace with every orthomosaic and its prepared levels as one .zip, in any browser. Open it with Open a workspace file.', guide: '' },
    { text: 'A shared folder now saves each change by itself a few seconds later. If a colleague saved first, you choose whose version to keep.', guide: '' },
    { text: 'In Brave, Backup and restore says how to switch on saving into folders.', guide: '' },
  ] },
  { version: '0.46.0', date: '2026-12-16T11:30:00Z', items: [
    { text: 'Undo and redo with the buttons under the map tools, or Ctrl+Z and Ctrl+Y.', guide: 'tidy' },
    { text: 'The timeline lists every change of this session: tap a step to go back to it. A change after going back starts a branch; the old one stays.', guide: 'tidy' },
    { text: 'Copy a selected shape or layer with Ctrl+C and paste it with Ctrl+V; Delete removes a selected shape. The timeline lists the keys.', guide: 'tidy' },
  ] },
  { version: '0.45.0', date: '2026-12-16T11:00:00Z', items: [
    { text: 'Move a trial with arrows along its own rows by a step or typed metres; turn it by dial or degrees around a corner, its middle or a point.', guide: 'place' },
    { text: 'A history of who changed what (name under Settings); lock a season or a single layer, shown with a lock beside its name.', guide: 'tidy' },
    { text: 'Save the workspace with its orthomosaics into a folder; their small levels go along, so another computer shows them at once.', guide: 'copy' },
    { text: 'Measuring stays on: a right click ends one, and they stay on the map until cleared. Menus have pictures; colour by value is per field.', guide: 'place' },
  ] },
  { version: '0.44.0', date: '2026-12-16T10:30:00Z', items: [
    { text: 'The ruler button only measures. Plots that fit, overlaps, go to coordinates, notes and printing have their own clipboard button.', guide: 'place' },
    { text: 'A right click on a row of the list opens a small menu right by it; hover a choice for what it does. The ⋯ keeps the full menu.', guide: 'tidy' },
    { text: 'Menus are split into clearly titled sections, and a layer inside a field package has a menu of its own.', guide: 'tidy' },
  ] },
  { version: '0.43.0', date: '2026-12-16T09:30:00Z', items: [
    { text: 'One tap on a shape selects it and marks its layer in the list, with its season at the top. A double tap opens it.', guide: 'tidy' },
    { text: 'A tap on a layer name in the list selects the layer as well as zooming to it.', guide: 'tidy' },
    { text: 'Colours are picked from a small row of coloured circles right above the Colour button.', guide: 'tidy' },
  ] },
  { version: '0.42.0', date: '2026-12-16T00:00:00Z', items: [
    { text: 'An empty map opens far out, on the equator over Africa. Zoom in to your own fields from there.', guide: 'start' },
    { text: 'Try the sample asks you to zoom in and tap the map, and puts the invented sample there.', guide: 'start' },
  ] },
  { version: '0.41.0', date: '2026-12-15T23:30:00Z', items: [
    { text: 'Notes on the map: Tools, Add a note here, then tap a place. Tap a pin to read, change, move or mark it done.', guide: 'field' },
    { text: 'Print a map: A4 or A3 at a fixed scale such as 1:500, with scale bar, north arrow and legend, or save it as PDF.', guide: 'export' },
  ] },
  { version: '0.40.0', date: '2026-12-15T22:30:00Z', items: [
    { text: 'A layer\'s table has Select by rule: tick the rows where, for example, yield is more than 4.5 and variety is one of A, B.', guide: 'tidy' },
    { text: 'Tap a shape for Zone around it, Offset copy, Cut with a line and Join with a neighbour.', guide: 'place' },
    { text: 'Tools has How many plots fit, Check overlaps against each other and the field outline, and Ground under plots per season.', guide: 'place' },
  ] },
  { version: '0.38.0', date: '2026-12-15T21:30:00Z', items: [
    { text: 'The ruler button on the map opens Tools: measure a distance with its direction, or an area in square metres and decares.', guide: 'place' },
    { text: 'Tools also reads the coordinates of a tapped point, and goes to coordinates you type or paste.', guide: 'place' },
    { text: 'An orthomosaic that sits a little off: its menu has Move it into place. Tap a spot on it, then where that spot really is.', guide: 'place' },
  ] },
  { version: '0.37.0', date: '2026-12-15T20:15:00Z', items: [
    { text: 'AB lines are drawn in a colour apart from the plots of their season; choose another under Colours and labels.', guide: 'data' },
    { text: 'Plot outlines, lines and AB lines each take a line type: solid, dashed, dotted and more, for one season or for all.', guide: 'data' },
    { text: 'Colours and labels has Reset to default and Presets; a saved preset travels with the workspace and its backup.', guide: 'data' },
    { text: 'Drawing catches on ends, crossings, midpoints and edges, and keeps lines square, parallel or in line. Snap sets what.', guide: 'place' },
  ] },
  { version: '0.36.0', date: '2026-12-15T19:45:00Z', items: [
    { text: 'Backup and restore can share everything into one OneDrive or Teams folder; colleagues open that folder and take what is new.', guide: '' },
    { text: 'Backup and restore writes seasons as MiniGIS project files: one season, every season, or everything in one file.', guide: '' },
  ] },
  { version: '0.35.0', date: '2026-12-15T19:30:00Z', items: [
    { text: 'A backup now holds a light preview of each orthomosaic, so a phone shows them under your plots without the large files.', guide: '' },
    { text: 'A picture shown from its preview is marked Preview in the list; choose its full file there to see it at full resolution.', guide: '' },
  ] },
  { version: '0.34.0', date: '2026-12-15T17:45:00Z', items: [
    { text: 'The ? button at the top opens help: the guide with a search box, and a one-minute tour of the screen.', guide: '' },
    { text: 'Try the sample now holds a finished trial with varieties, a field boundary and a guide line.', guide: 'start' },
    { text: 'A trial\'s menu and the Add list are sorted under headings, so things are quicker to find.', guide: 'words' },
    { text: 'After an update this list tells you what is new. Settings shows the version and when it was released.', guide: '' },
  ] },
  { version: '0.33.1', date: '2026-12-15T17:03:00Z', items: [
    { text: 'A new trial goes to the latest season unless you choose another.', guide: 'build' },
    { text: 'A season can be protected, so that nothing in it is changed by accident.', guide: 'tidy' },
  ] },
  { version: '0.33.0', date: '2026-12-15T16:49:00Z', items: [
    { text: 'Drone pictures named with the date first are listed by season, by location or by drone.', guide: 'tidy' },
    { text: 'The trial builder asks which season the new trial goes to.', guide: 'build' },
  ] },
  { version: '0.31.1', date: '2026-12-15T16:30:00Z', items: [
    { text: 'The planner is now called Field Trial Planner.', guide: '' },
  ] },
  { version: '0.31.0', date: '2026-12-15T14:33:00Z', items: [
    { text: 'Shapes that landed far away from the rest are found and can be put right.', guide: 'tidy' },
  ] },
  { version: '0.30.0', date: '2026-12-15T14:18:00Z', items: [
    { text: 'A field opens to show the layers inside it, each with its own switch.', guide: 'tidy' },
    { text: 'On a phone, a long press on a row opens its menu.', guide: 'words' },
  ] },
  { version: '0.29.0', date: '2026-12-15T14:11:00Z', items: [
    { text: 'A file that is added twice is noticed and asked about.', guide: 'tidy' },
    { text: 'A backup can take the drone pictures along, in a folder for another computer.', guide: 'tidy' },
  ] },
  { version: '0.28.0', date: '2026-12-15T14:00:00Z', items: [
    { text: 'Draw areas, lines and points by hand, into layers of your own.', guide: 'tidy' },
  ] },
  { version: '0.27.0', date: '2026-12-15T13:43:00Z', items: [
    { text: 'A tapped shape shows its size and what can be done with it.', guide: 'tidy' },
    { text: 'Guide lines have a switch and a colour each.', guide: 'place' },
  ] },
  { version: '0.26.0', date: '2026-12-15T13:35:00Z', items: [
    { text: 'Every layer has a table: type in the cells, add and fill columns.', guide: 'tidy' },
  ] },
  { version: '0.25.0', date: '2026-12-15T13:22:00Z', items: [
    { text: 'Sort seasons and layers by name and lock their order.', guide: 'tidy' },
    { text: 'Rename many layers at once, also through a spreadsheet.', guide: 'tidy' },
  ] },
  { version: '0.24.0', date: '2026-12-15T13:14:00Z', items: [
    { text: 'Every row has a tick box, and a right click opens its menu.', guide: 'tidy' },
  ] },
  { version: '0.23.0', date: '2026-12-15T13:05:00Z', items: [
    { text: 'The search looks at layer names only, so a year no longer brings up a whole season.', guide: 'tidy' },
  ] },
];

export const APP_VERSION = RELEASES[0].version;
export const RELEASED = RELEASES[0].date;

/** -1, 0 or 1 for two versions such as "0.9.0" and "0.10.1"; parts count as numbers. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The releases to tell a user about, newest first.
 * `seen` is the version they last opened ('' or null: never noted). Someone who has never been here
 * and has nothing on the map gets none; someone with data from before versions were noted gets the
 * latest `fallback` releases.
 */
export function newsSince(seen, hasData, list = RELEASES, fallback = 3) {
  if (!seen) return hasData ? list.slice(0, fallback) : [];
  return list.filter((r) => compareVersions(r.version, seen) > 0);
}

/** "15 December 2026, 18:30" in the user's own time zone and language settings. */
export function releaseTime(iso, where = locale()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(where, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
