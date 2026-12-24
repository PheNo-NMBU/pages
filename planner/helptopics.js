// Help inside the app, the part without a screen: finding a topic of the guide, and the steps of the tour. Pure.

import { lang, tx } from '../mgis2x/i18n.js';

/** The guide in the language of the page. Its sections have the same ids in both. */
export const GUIDE_FILE = lang === 'nb' ? 'guide.nb.html' : 'guide.html';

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
  { key: 'welcome', targets: [], title: tx('A one-minute tour'),
    text: tx('Three steps: design a trial, place it on the map, save files for the machine. The tour uses an invented sample, which is added to the map now if it is not there.'), guide: 'words' },
  { key: 'trial', targets: ['#inspector:not([hidden])', '#map'], title: tx('The selected trial'),
    text: tx('Tap a shape on the map and this bar shows what it is and its main work. For a trial: Move (drag it, turn it, or type the place), Design, Labels and Export. The ⋯ button has everything else.'), guide: 'place' },
  { key: 'add', targets: ['#btn-add'], title: tx('Everything comes in here'),
    text: tx('Add opens a MiniGIS project or other layers, starts a new trial, and takes drone pictures.'), guide: 'start' },
  { key: 'list', targets: ['#panel .ptabs', '#btn-layers'], title: tx('Layers, images and the map'),
    text: tx('A season holds everything for one year: each row has a switch and ⋯ for its menu. The Images tab lists your orthomosaics; the Map tab holds the background and the coordinate system. On a phone this is behind the Layers button.'), guide: 'start' },
  { key: 'help', targets: ['#btn-help', '#btn-more'], title: tx('Help is always here'),
    text: tx('Help opens the guide inside the app, with a search box, this tour and what is new. Remove the sample from its season\'s menu when you are done.'), guide: '' },
];
