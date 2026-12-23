/**
 * The app speaks American English (Phương, 2026-12-16). Checks what users read: every text in src/i18n/en and the
 * permission texts of app.json (STARTER: add the app's own content, e.g. a catalog). Keys and code may spell as they like.
 */
import appJson from '../../../app.json';

import { resources } from '../resources';

const BRITISH =
  /\b\w*(colour|licence|practis|favourit|centre|grey|armour|honour|neighbour|behaviour|flavour|jeweller|pyjama|mould|catalogue|cancelled|cancelling|travell|moustache|doughnut|litre|metre|theatre|analys(?:e|ing)\b|(?:organ|real|recogn|custom|minim|maxim|apolog|memor)is(?:e|ing|ation))\w*|\b(whilst|tyres?|trousers|plaits?|anticlockwise|torch|learnt)\b/i;
/** "42 %" is written "42%" in English. */
const SPACED_PERCENT = /[\d}] %/;

/** Every text in a tree with its path; `{{licence}}` is a key, so only `{}` is left of it. */
const texts = (o: unknown, at: string): [string, string][] =>
  typeof o === 'string' ? [[at, o.replace(/\{\{.*?\}\}/g, '{}')]] : o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => texts(v, `${at}.${k}`)) : [];

const wrong = (list: [string, string][], rule: RegExp) => list.filter(([, s]) => rule.test(s)).map(([at, s]) => `${at}: ${s}`);

it('the rule sees British spelling and leaves American alone', () => {
  for (const s of ['Default line colour', 'Design credits & licences', 'Only while practising', 'Favourites', 'top centre', 'Dove grey', 'Wide trousers', 'Customise']) expect(s).toMatch(BRITISH);
  for (const s of ['Colors', 'License', 'practicing', 'Favorites', 'top center', 'Dove gray', 'exercise', 'surprised', 'Cancel', 'Advertise']) expect(s).not.toMatch(BRITISH);
});

it('i18n', () => {
  const all = Object.entries(resources.en).flatMap(([ns, o]) => texts(o, ns));
  expect(all.length).toBeGreaterThan(100);
  expect(wrong(all, BRITISH)).toEqual([]);
  expect(wrong(all, SPACED_PERCENT)).toEqual([]);
});

it('app.json: what the system shows when it asks for the camera or the photos', () => {
  expect(wrong(texts(appJson, 'app').filter(([, s]) => s.includes(' ')), BRITISH)).toEqual([]);
});
