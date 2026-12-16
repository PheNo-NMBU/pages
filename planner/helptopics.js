// Help inside the app, the part without a screen: finding a topic of the guide, and the steps of the tour. Pure.

/**
 * The topics that hold every word of the query, those with a word in the title first.
 * @param {{id: string, title: string, text: string}[]} topics
 * @param {string} query words; case does not count
 */
export function matchTopics(topics, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return topics;
  const low = (s) => String(s || '').toLowerCase();
  return topics
    .filter((t) => words.every((w) => low(t.title).includes(w) || low(t.text).includes(w)))
    .map((t, i) => ({ t, i, inTitle: words.some((w) => low(t.title).includes(w)) }))
    .sort((a, b) => (b.inTitle - a.inTitle) || (a.i - b.i))
    .map((x) => x.t);
}

/**
 * The tour. `targets` are tried in order and the first one on the screen is pointed at
 * ({trial} stands for the id of the sample's trial); none means the text stands in the middle.
 * `guide` is the section of guide.html that says more.
 */
export const TOUR_STEPS = [
  { key: 'welcome', targets: [], title: 'A one-minute tour',
    text: 'The planner does what you did in MiniGIS before sowing: build a trial, put it in the right place, and make the files for the tractor or the plot seeder. The tour uses an invented sample, which is added to the map now if it is not there.', guide: 'words' },
  { key: 'add', targets: ['#btn-add'], title: 'Everything comes in here',
    text: 'Add… opens a MiniGIS project or other layers, starts a new trial, and takes drone pictures. Saving a copy of your work is in the same list, under Save and restore.', guide: 'start' },
  { key: 'list', targets: ['#panel .prow[data-group]', '#btn-layers'], title: 'Seasons and layers',
    text: 'A season holds everything for one year. Every row has a switch that shows or hides it, and three dots that open its menu. On a phone the list is behind the Layers button.', guide: 'start' },
  { key: 'trial', targets: ['#panel .prow[data-field="{trial}"] [data-act="f-menu"]', '#btn-layers'], title: 'A trial and its menu',
    text: 'This is the sample\'s trial: 4 replicates of 20 varieties. Its three dots open a menu in five parts: place it, change its design and plots, export it, use it in the field, and keep it tidy.', guide: 'build' },
  { key: 'map', targets: ['#map'], title: 'On the map',
    text: 'Tap a shape to select it and its layer; double tap it to see what it is. To move a trial, open Position and turning… in its menu, then drag inside its frame or turn it by a corner. A guide line along a field edge helps to get it straight.', guide: 'place' },
  { key: 'export', targets: ['#panel .prow[data-field="{trial}"] [data-act="f-menu"]', '#btn-layers'], title: 'Files for people and machines',
    text: 'Export… in the same menu makes files for a map on the phone, for the Trimble display or the WINTERSTEIGER seeder, and for MiniGIS. A small map shows exactly what will be written.', guide: 'export' },
  { key: 'help', targets: ['#btn-help'], title: 'Help is always here',
    text: 'The ? button opens the guide inside the app, with a search box, this tour and the list of what is new. You can remove the sample from its season\'s menu when you are done.', guide: '' },
];
