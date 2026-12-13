import type { Category } from './model.ts';

/**
 * Zweistufige Ziel-Taxonomie (URS Kapitel 3.3):
 * 9 Hauptgruppen + zugehörige Unterkategorien.
 */
export const MAIN_CATEGORIES: Category[] = [
  { id: 'cat-main-backen', parentId: null, name: 'Backen', slug: 'backen' },
  { id: 'cat-main-hauptgerichte', parentId: null, name: 'Hauptgerichte', slug: 'hauptgerichte' },
  { id: 'cat-main-dessert', parentId: null, name: 'Dessert & Süssspeisen', slug: 'dessert-suessspeisen' },
  { id: 'cat-main-suppen', parentId: null, name: 'Suppen', slug: 'suppen' },
  { id: 'cat-main-snacks', parentId: null, name: 'Snacks & Frühstück', slug: 'snacks-fruehstueck' },
  { id: 'cat-main-beilagen', parentId: null, name: 'Beilagen & Saucen', slug: 'beilagen-saucen' },
  { id: 'cat-main-getraenke', parentId: null, name: 'Getränke', slug: 'getraenke' },
  { id: 'cat-main-vorspeisen', parentId: null, name: 'Vorspeisen & Salate', slug: 'vorspeisen-salate' },
  { id: 'cat-main-vorrat', parentId: null, name: 'Vorrat & Grundrezepte', slug: 'vorrat-grundrezepte' },
];

export const SUB_CATEGORIES: Category[] = [
  { id: 'cat-sub-torte-kuchen-strudel', parentId: 'cat-main-backen', name: 'Torte / Kuchen / Strudel', slug: 'torte-kuchen-strudel' },
  { id: 'cat-sub-kekse', parentId: 'cat-main-backen', name: 'Kekse', slug: 'kekse' },
  { id: 'cat-sub-brot', parentId: 'cat-main-backen', name: 'Brot', slug: 'brot' },
  { id: 'cat-sub-muffin', parentId: 'cat-main-backen', name: 'Muffin', slug: 'muffin' },

  { id: 'cat-sub-hauptspeise', parentId: 'cat-main-hauptgerichte', name: 'Hauptspeise', slug: 'hauptspeise' },
  { id: 'cat-sub-fleisch', parentId: 'cat-main-hauptgerichte', name: 'Fleisch', slug: 'fleisch' },
  { id: 'cat-sub-gemuesegericht', parentId: 'cat-main-hauptgerichte', name: 'Gemüsegericht', slug: 'gemuesegericht' },
  { id: 'cat-sub-hausmannskost', parentId: 'cat-main-hauptgerichte', name: 'Hausmannskost', slug: 'hausmannskost' },
  { id: 'cat-sub-fisch', parentId: 'cat-main-hauptgerichte', name: 'Fisch', slug: 'fisch' },

  { id: 'cat-sub-dessert', parentId: 'cat-main-dessert', name: 'Dessert', slug: 'dessert' },
  { id: 'cat-sub-suessspeise', parentId: 'cat-main-dessert', name: 'Süssspeise', slug: 'suessspeise' },
  { id: 'cat-sub-eis', parentId: 'cat-main-dessert', name: 'Eis', slug: 'eis' },

  { id: 'cat-sub-suppe', parentId: 'cat-main-suppen', name: 'Suppe', slug: 'suppe' },

  { id: 'cat-sub-snack', parentId: 'cat-main-snacks', name: 'Snack', slug: 'snack' },
  { id: 'cat-sub-fruehstueck', parentId: 'cat-main-snacks', name: 'Frühstück', slug: 'fruehstueck' },

  { id: 'cat-sub-beilage', parentId: 'cat-main-beilagen', name: 'Beilage', slug: 'beilage' },
  { id: 'cat-sub-sugo', parentId: 'cat-main-beilagen', name: 'Sugo', slug: 'sugo' },
  { id: 'cat-sub-sauce', parentId: 'cat-main-beilagen', name: 'Sauce', slug: 'sauce' },

  { id: 'cat-sub-getraenk', parentId: 'cat-main-getraenke', name: 'Getränk', slug: 'getraenk' },
  { id: 'cat-sub-saft', parentId: 'cat-main-getraenke', name: 'Saft', slug: 'saft' },
  { id: 'cat-sub-likoer', parentId: 'cat-main-getraenke', name: 'Likör', slug: 'likoer' },

  { id: 'cat-sub-vorspeise', parentId: 'cat-main-vorspeisen', name: 'Vorspeise', slug: 'vorspeise' },
  { id: 'cat-sub-salat', parentId: 'cat-main-vorspeisen', name: 'Salat', slug: 'salat' },

  { id: 'cat-sub-grundrezept', parentId: 'cat-main-vorrat', name: 'Grundrezept', slug: 'grundrezept' },
  { id: 'cat-sub-eingekocht', parentId: 'cat-main-vorrat', name: 'Eingekocht', slug: 'eingekocht' },
  { id: 'cat-sub-eingelegt', parentId: 'cat-main-vorrat', name: 'Eingelegt', slug: 'eingelegt' },
];

export const ALL_CATEGORIES: Category[] = [...MAIN_CATEGORIES, ...SUB_CATEGORIES];

function normalizeCategoryKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[–—-]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/ß/g, 'ss');
}

const LEGACY_CATEGORY_MAP = new Map<string, string>([
  ['torten - kuchen - strudel', 'cat-sub-torte-kuchen-strudel'],
  ['hauptspeise', 'cat-sub-hauptspeise'],
  ['kekse', 'cat-sub-kekse'],
  ['dessert', 'cat-sub-dessert'],
  ['suppe', 'cat-sub-suppe'],
  ['snacks', 'cat-sub-snack'],
  ['süssspeise', 'cat-sub-suessspeise'],
  ['fleischgerichte', 'cat-sub-fleisch'],
  ['zuspeise', 'cat-sub-beilage'],
  ['getränke', 'cat-sub-getraenk'],
  ['vorspeise', 'cat-sub-vorspeise'],
  ['brot', 'cat-sub-brot'],
  ['gemüse', 'cat-sub-gemuesegericht'],
  ['muffin', 'cat-sub-muffin'],
  ['hausmanskost', 'cat-sub-hausmannskost'],
  ['hausmannskost', 'cat-sub-hausmannskost'],
  ['grundrezept', 'cat-sub-grundrezept'],
  ['sugo', 'cat-sub-sugo'],
  ['saucen', 'cat-sub-sauce'],
  ['eingekochtes', 'cat-sub-eingekocht'],
  ['eingelegtes', 'cat-sub-eingelegt'],
  ['fisch', 'cat-sub-fisch'],
  ['salat', 'cat-sub-salat'],
  ['eis', 'cat-sub-eis'],
  ['saft', 'cat-sub-saft'],
  ['likör', 'cat-sub-likoer'],
  ['frühstück', 'cat-sub-fruehstueck'],
]);

export function mapLegacyCategory(rawCategory: string): string | null {
  const key = normalizeCategoryKey(rawCategory);
  if (key === 'anleitung') return null;
  return LEGACY_CATEGORY_MAP.get(key) ?? null;
}

/**
 * Wörterbuch österreichischer Küchensprache (URS Anhang B).
 */
export const KITCHEN_SYNONYMS: Array<[string, string[]]> = [
  ['germ', ['hefe', 'trockenhefe', 'germ']],
  ['sz', ['salz']],
  ['zu', ['zucker']],
  ['vz', ['vanillezucker']],
  ['staubzucker', ['puderzucker']],
  ['obers', ['sahne', 'schlagsahne', 'schlagobers']],
  ['schlagrahm', ['sahne', 'schlagsahne', 'obers']],
  ['topfen', ['quark']],
  ['brösel', ['semmelbrösel', 'paniermehl']],
  ['semmel', ['brötchen', 'weckerl']],
  ['weckerl', ['brötchen', 'semmel']],
  ['erdäpfel', ['kartoffeln', 'kartoffel']],
  ['paradeiser', ['tomaten', 'tomate']],
  ['melanzani', ['aubergine', 'auberginen']],
  ['karfiol', ['blumenkohl']],
  ['fisolen', ['grüne bohnen', 'bohnen']],
  ['kren', ['meerrettich']],
  ['ribisel', ['johannisbeere', 'johannisbeeren']],
  ['holler', ['holunder']],
  ['schwarzbeeren', ['heidelbeere', 'heidelbeeren', 'blaubeeren']],
  ['marillen', ['aprikose', 'aprikosen']],
  ['weichseln', ['sauerkirsche', 'sauerkirschen']],
  ['sugo', ['tomatensauce']],
  ['kelomat', ['schnellkochtopf', 'druckkochtopf']],
];

/**
 * Einheiten und kanonische Umrechnungsfaktoren (URS 3.7).
 */
export const UNIT_FACTORS: Record<string, { canonical: string; factor: number; base: 'g' | 'ml' | 'count' | 'none' }> = {
  g: { canonical: 'g', factor: 1, base: 'g' },
  dag: { canonical: 'dag', factor: 10, base: 'g' },
  kg: { canonical: 'kg', factor: 1000, base: 'g' },
  ml: { canonical: 'ml', factor: 1, base: 'ml' },
  l: { canonical: 'l', factor: 1000, base: 'ml' },
  el: { canonical: 'EL', factor: 15, base: 'ml' },
  tl: { canonical: 'TL', factor: 5, base: 'ml' },
  tasse: { canonical: 'Tasse', factor: 200, base: 'ml' },
  prise: { canonical: 'Prise', factor: 1, base: 'none' },
  stk: { canonical: 'Stück', factor: 1, base: 'count' },
  stück: { canonical: 'Stück', factor: 1, base: 'count' },
  p: { canonical: 'Packung', factor: 1, base: 'none' },
  pck: { canonical: 'Packung', factor: 1, base: 'none' },
  pkg: { canonical: 'Packung', factor: 1, base: 'none' },
  packung: { canonical: 'Packung', factor: 1, base: 'none' },
  würfel: { canonical: 'Würfel', factor: 1, base: 'none' },
  becher: { canonical: 'Becher', factor: 1, base: 'none' },
  dose: { canonical: 'Dose', factor: 1, base: 'none' },
};

/**
 * Kürzellegende für Personen, Anlässe und Quellen (URS Anhang C).
 */
export const PERSON_OCCASION_LEGEND: Record<
  string,
  { kind: 'person' | 'anlass' | 'quelle'; label: string; confirmed: boolean }
> = {
  WW10: { kind: 'anlass', label: 'Sommerlager 2010', confirmed: true },
  E6: { kind: 'person', label: 'Gudrun & Philipp (E6)', confirmed: true },
  E6S: { kind: 'anlass', label: 'Spieleabend', confirmed: true },
  MA: { kind: 'person', label: 'Mutti', confirmed: true },
  F: { kind: 'person', label: 'Franz', confirmed: true },
  PA: { kind: 'person', label: 'Pa', confirmed: true },
  FASG: { kind: 'anlass', label: 'Fasching', confirmed: true },
  RDE: { kind: 'person', label: 'WS, MA, GK, RC', confirmed: true },
  WS: { kind: 'person', label: 'Wolfi & Sandi', confirmed: true },
  'MA+': { kind: 'person', label: 'Mona & Andi', confirmed: true },
  A: { kind: 'person', label: 'Alli', confirmed: true },
  H: { kind: 'person', label: 'Hedda', confirmed: true },
  'HZ SH': { kind: 'anlass', label: 'Hochzeit Huber & Sonja', confirmed: true },
  'ERSTK JKB': { kind: 'anlass', label: 'Erstkommunion Jakob', confirmed: true },
  FLHU: { kind: 'anlass', label: 'Geburtstag Florian & Hubert', confirmed: true },
  OT: { kind: 'person', label: 'Onkel Klaus & Tante Ingrid', confirmed: true },
  TUPPER: { kind: 'anlass', label: 'Tupperwareparty', confirmed: true },
  MRCA: { kind: 'person', label: 'Pilzfreunde', confirmed: true },
  MT2: { kind: 'person', label: 'Gudrun & Suse', confirmed: true },
  MT4: { kind: 'person', label: 'Gudrun, Suse, Philipp & Stefan', confirmed: true },
  RPP: { kind: 'anlass', label: 'Roppen', confirmed: true },
  'W.OMA': { kind: 'person', label: 'W. Oma', confirmed: false },
  'W.O.': { kind: 'person', label: 'W. Oma', confirmed: false },
  'H.OMA': { kind: 'person', label: 'H. Oma', confirmed: false },
  MUTTI: { kind: 'person', label: 'Mutti', confirmed: false },
  HEDDA: { kind: 'person', label: 'Hedda', confirmed: true },
  I: { kind: 'quelle', label: 'Internet', confirmed: false },
  TV: { kind: 'quelle', label: 'TV', confirmed: true },
  'TV GUSTO': { kind: 'quelle', label: 'TV Gusto', confirmed: true },
  'TV-GUSTO': { kind: 'quelle', label: 'TV Gusto', confirmed: true },
  BUCH: { kind: 'quelle', label: 'Kochbuch', confirmed: true },
  KK1: { kind: 'quelle', label: 'Kochkurs 1', confirmed: false },
  KK2: { kind: 'quelle', label: 'Kochkurs 2', confirmed: false },
  KK3: { kind: 'quelle', label: 'Kochkurs 3', confirmed: false },
  'CHEFKOCH.DE': { kind: 'quelle', label: 'chefkoch.de', confirmed: true },
  'VOX.DE': { kind: 'quelle', label: 'vox.de', confirmed: true },
};
