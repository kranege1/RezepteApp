import type { Ingredient, OnlineCalorieCandidate, Recipe } from '@rezepte/shared';
import { normalizeIngredientKey, splitIngredientParts } from './ingredientHelper';

export async function fetchOnlineCalories(query: string): Promise<OnlineCalorieCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(`/api/calories/search?q=${encodeURIComponent(q)}`, {
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Kalorien-Suche fehlgeschlagen (${res.status})`);
  const data = (await res.json()) as { results?: OnlineCalorieCandidate[] };
  return data.results ?? [];
}

export interface CalorieEntry {
  kcalPer100: number;
  gramsPerPiece?: number;
}

export type CalorieOverrideMap = Record<string, CalorieEntry>;

export interface IngredientCalorieResult {
  key: string;
  kcal: number | null;
  gramsUsed: number | null;
  entry: CalorieEntry | null;
  isZeroCalorie: boolean;
}

export type CalorieTrafficLight = 'green' | 'yellow' | 'red';

export interface RecipeCalorieResult {
  totalKcal: number;
  perUnitKcal: number;
  unitLabel: 'P.' | 'Stk.';
  divisor: number;
  countedIngredients: number;
  totalIngredients: number;
  isEstimate: boolean;
  trafficLight: CalorieTrafficLight;
}

/**
 * Basis-Kalorientabelle (kcal pro 100 g / 100 ml, optional Standardgewicht pro Stück in g).
 * Schlüssel entsprechen normalizeIngredientKey().
 */
export const DEFAULT_CALORIE_DB: Record<string, CalorieEntry> = {
  // Fette & Öle
  öl: { kcalPer100: 884 },
  olivenöl: { kcalPer100: 884 },
  sonnenblumenöl: { kcalPer100: 884 },
  rapsöl: { kcalPer100: 884 },
  kürbiskernöl: { kcalPer100: 884 },
  sesamöl: { kcalPer100: 884 },
  kokosöl: { kcalPer100: 862 },
  butter: { kcalPer100: 741, gramsPerPiece: 10 },
  butterschmalz: { kcalPer100: 895 },
  margarine: { kcalPer100: 717 },
  diätmargarine: { kcalPer100: 400 },
  schmalz: { kcalPer100: 900 },

  // Mehl, Getreide, Teige & Backzutaten
  mehl: { kcalPer100: 364 },
  weizenmehl: { kcalPer100: 364 },
  vollkornmehl: { kcalPer100: 339 },
  'weizen-vollkornmehl': { kcalPer100: 339 },
  dinkelmehl: { kcalPer100: 350 },
  roggenmehl: { kcalPer100: 335 },
  speisestärke: { kcalPer100: 381 },
  maisstärke: { kcalPer100: 381 },
  maizena: { kcalPer100: 381 },
  grieß: { kcalPer100: 333 },
  weizengrieß: { kcalPer100: 333 },
  hartweizengrieß: { kcalPer100: 333 },
  haferflocken: { kcalPer100: 372 },
  semmelbrösel: { kcalPer100: 355 },
  paniermehl: { kcalPer100: 355 },
  polenta: { kcalPer100: 350 },
  reis: { kcalPer100: 350 },
  basmatireis: { kcalPer100: 350 },
  risottoreis: { kcalPer100: 350 },
  nudeln: { kcalPer100: 355 },
  spaghetti: { kcalPer100: 355 },
  vollkornspaghetti: { kcalPer100: 345 },
  penne: { kcalPer100: 355 },
  tagliatelle: { kcalPer100: 355 },
  lasagneblätter: { kcalPer100: 355, gramsPerPiece: 20 },
  strudelteig: { kcalPer100: 300, gramsPerPiece: 60 },
  strudelteigblätter: { kcalPer100: 300, gramsPerPiece: 60 },
  blätterteig: { kcalPer100: 370, gramsPerPiece: 275 },
  mürbteig: { kcalPer100: 410, gramsPerPiece: 300 },
  pizzateig: { kcalPer100: 265, gramsPerPiece: 400 },
  brot: { kcalPer100: 240, gramsPerPiece: 45 },
  schwarzbrot: { kcalPer100: 220, gramsPerPiece: 45 },
  graubrot: { kcalPer100: 230, gramsPerPiece: 45 },
  weißbrot: { kcalPer100: 265, gramsPerPiece: 35 },
  toastbrot: { kcalPer100: 265, gramsPerPiece: 25 },
  vollkorntoast: { kcalPer100: 250, gramsPerPiece: 25 },
  semmel: { kcalPer100: 260, gramsPerPiece: 55 },
  'vollkornsemmel-würfel': { kcalPer100: 250 },
  biskotten: { kcalPer100: 390, gramsPerPiece: 8 },
  vollkornbiskotten: { kcalPer100: 375, gramsPerPiece: 8 },
  'vollkorn-weizenfladen': { kcalPer100: 290, gramsPerPiece: 55 },
  tortilla: { kcalPer100: 290, gramsPerPiece: 55 },
  hefe: { kcalPer100: 105, gramsPerPiece: 42 },
  trockenhefe: { kcalPer100: 325, gramsPerPiece: 7 },
  backpulver: { kcalPer100: 97, gramsPerPiece: 16 },
  natron: { kcalPer100: 0 },
  gelatine: { kcalPer100: 335, gramsPerPiece: 1.7 },
  blattgelatine: { kcalPer100: 335, gramsPerPiece: 1.7 },
  puddingpulver: { kcalPer100: 350, gramsPerPiece: 37 },
  schokopuddingpulver: { kcalPer100: 360, gramsPerPiece: 40 },

  // Zucker, Süßungsmittel & Schokolade
  zucker: { kcalPer100: 400 },
  kristallzucker: { kcalPer100: 400 },
  brauner: { kcalPer100: 395 },
  rohrzucker: { kcalPer100: 395 },
  puderzucker: { kcalPer100: 400 },
  vanillezucker: { kcalPer100: 394, gramsPerPiece: 8 },
  gelierzucker: { kcalPer100: 395 },
  honig: { kcalPer100: 304 },
  ahornsirup: { kcalPer100: 260 },
  marmelade: { kcalPer100: 250 },
  marillenmarmelade: { kcalPer100: 250 },
  apfelmus: { kcalPer100: 55 },
  süßstoff: { kcalPer100: 0 },
  streusüße: { kcalPer100: 0 },
  streusüßstoff: { kcalPer100: 0 },
  schokolade: { kcalPer100: 540 },
  zartbitterschokolade: { kcalPer100: 530 },
  vollmilchschokolade: { kcalPer100: 545 },
  kuvertüre: { kcalPer100: 540 },
  kakao: { kcalPer100: 228 },
  kakaopulver: { kcalPer100: 228 },
  nutella: { kcalPer100: 539 },

  // Eier & Milchprodukte
  ei: { kcalPer100: 155, gramsPerPiece: 60 },
  eigelb: { kcalPer100: 322, gramsPerPiece: 18 },
  eiweiß: { kcalPer100: 52, gramsPerPiece: 35 },
  milch: { kcalPer100: 64 },
  vollmilch: { kcalPer100: 64 },
  magermilch: { kcalPer100: 35 },
  buttermilch: { kcalPer100: 38 },
  kokosmilch: { kcalPer100: 190 },
  'kokosmilch light': { kcalPer100: 110 },
  sahne: { kcalPer100: 300 },
  obers: { kcalPer100: 290 },
  'obers fettreduziert': { kcalPer100: 190 },
  'schlagobers fettreduziert': { kcalPer100: 190 },
  rahm: { kcalPer100: 200 },
  'rahm fettreduziert': { kcalPer100: 150 },
  sauerrahm: { kcalPer100: 200 },
  schmand: { kcalPer100: 240 },
  'crème fraîche': { kcalPer100: 300 },
  joghurt: { kcalPer100: 61 },
  magerjoghurt: { kcalPer100: 42 },
  quark: { kcalPer100: 75 },
  magertopfen: { kcalPer100: 68 },
  speisetopfen: { kcalPer100: 100 },
  mascarpone: { kcalPer100: 410 },
  ricotta: { kcalPer100: 174 },
  frischkäse: { kcalPer100: 240 },
  'frischkäse fettreduziert': { kcalPer100: 140 },
  mozzarella: { kcalPer100: 240, gramsPerPiece: 125 },
  'mozzarella light': { kcalPer100: 160, gramsPerPiece: 125 },
  parmesan: { kcalPer100: 402 },
  käse: { kcalPer100: 350 },
  gouda: { kcalPer100: 356 },
  emmentaler: { kcalPer100: 382 },
  bergkäse: { kcalPer100: 390 },
  feta: { kcalPer100: 264 },
  schafskäse: { kcalPer100: 264 },

  // Fleisch, Wurst & Fisch
  rindfleisch: { kcalPer100: 150 },
  rindfaschiertes: { kcalPer100: 175 },
  faschiertes: { kcalPer100: 220 },
  hackfleisch: { kcalPer100: 220 },
  schweinefleisch: { kcalPer100: 165 },
  schweinsfilet: { kcalPer100: 125, gramsPerPiece: 150 },
  schweinsfilets: { kcalPer100: 125, gramsPerPiece: 150 },
  schnitzel: { kcalPer100: 145, gramsPerPiece: 150 },
  kalbfleisch: { kcalPer100: 130 },
  hähnchen: { kcalPer100: 125 },
  hähnchenbrust: { kcalPer100: 110, gramsPerPiece: 160 },
  hühnerbrust: { kcalPer100: 110, gramsPerPiece: 160 },
  pute: { kcalPer100: 115 },
  putenbrust: { kcalPer100: 108 },
  rehfilet: { kcalPer100: 115 },
  speck: { kcalPer100: 400 },
  hamburgerspeck: { kcalPer100: 280 },
  bauchspeck: { kcalPer100: 420 },
  schinken: { kcalPer100: 120 },
  prosciutto: { kcalPer100: 230 },
  wurst: { kcalPer100: 280 },
  lachs: { kcalPer100: 208, gramsPerPiece: 160 },
  lachsfilet: { kcalPer100: 208, gramsPerPiece: 160 },
  lachsfilets: { kcalPer100: 208, gramsPerPiece: 160 },
  forelle: { kcalPer100: 120 },
  saibling: { kcalPer100: 120 },
  thunfisch: { kcalPer100: 115, gramsPerPiece: 150 },
  garnelen: { kcalPer100: 85 },
  sardellenfilet: { kcalPer100: 210, gramsPerPiece: 5 },
  fisch: { kcalPer100: 140 },

  // Gemüse & Hülsenfrüchte
  kartoffel: { kcalPer100: 77, gramsPerPiece: 100 },
  kartoffeln: { kcalPer100: 77, gramsPerPiece: 100 },
  tomate: { kcalPer100: 18, gramsPerPiece: 100 },
  tomaten: { kcalPer100: 18, gramsPerPiece: 100 },
  kirschtomaten: { kcalPer100: 18, gramsPerPiece: 15 },
  zwiebel: { kcalPer100: 40, gramsPerPiece: 80 },
  zwiebeln: { kcalPer100: 40, gramsPerPiece: 80 },
  schalotte: { kcalPer100: 72, gramsPerPiece: 30 },
  knoblauch: { kcalPer100: 149, gramsPerPiece: 3 },
  knoblauchzehe: { kcalPer100: 149, gramsPerPiece: 3 },
  knoblauchzehen: { kcalPer100: 149, gramsPerPiece: 3 },
  karotte: { kcalPer100: 41, gramsPerPiece: 80 },
  karotten: { kcalPer100: 41, gramsPerPiece: 80 },
  möhre: { kcalPer100: 41, gramsPerPiece: 80 },
  möhren: { kcalPer100: 41, gramsPerPiece: 80 },
  paprika: { kcalPer100: 31, gramsPerPiece: 150 },
  gurke: { kcalPer100: 15, gramsPerPiece: 300 },
  zucchini: { kcalPer100: 17, gramsPerPiece: 200 },
  aubergine: { kcalPer100: 25, gramsPerPiece: 250 },
  spinat: { kcalPer100: 23 },
  blattspinat: { kcalPer100: 23 },
  rucola: { kcalPer100: 25, gramsPerPiece: 40 },
  salat: { kcalPer100: 15, gramsPerPiece: 150 },
  weißkraut: { kcalPer100: 25 },
  rotkraut: { kcalPer100: 29 },
  sauerkraut: { kcalPer100: 19 },
  blumenkohl: { kcalPer100: 25 },
  brokkoli: { kcalPer100: 34 },
  lauch: { kcalPer100: 31, gramsPerPiece: 180 },
  sellerie: { kcalPer100: 26 },
  stangensellerie: { kcalPer100: 16 },
  kürbis: { kcalPer100: 26 },
  hokkaidokürbis: { kcalPer100: 65 },
  rhabarber: { kcalPer100: 21 },
  spargel: { kcalPer100: 18 },
  kohlröschen: { kcalPer100: 40 },
  schwarzwurzeln: { kcalPer100: 55 },
  pilze: { kcalPer100: 22 },
  champignons: { kcalPer100: 22 },
  waldpilze: { kcalPer100: 25 },
  erbsen: { kcalPer100: 81 },
  linsen: { kcalPer100: 320 },
  kichererbsen: { kcalPer100: 130, gramsPerPiece: 240 },
  bohnen: { kcalPer100: 110 },
  käferbohnen: { kcalPer100: 310 },
  mais: { kcalPer100: 86 },
  'rote rüben': { kcalPer100: 43 },
  avocado: { kcalPer100: 160, gramsPerPiece: 150 },
  oliven: { kcalPer100: 145 },
  kapern: { kcalPer100: 23 },
  chilischote: { kcalPer100: 40, gramsPerPiece: 10 },
  chilischoten: { kcalPer100: 40, gramsPerPiece: 10 },
  ingwer: { kcalPer100: 80, gramsPerPiece: 20 },

  // Obst & Nüsse
  apfel: { kcalPer100: 52, gramsPerPiece: 150 },
  äpfel: { kcalPer100: 52, gramsPerPiece: 150 },
  birne: { kcalPer100: 57, gramsPerPiece: 150 },
  banane: { kcalPer100: 89, gramsPerPiece: 120 },
  zitrone: { kcalPer100: 29, gramsPerPiece: 80 },
  biozitronen: { kcalPer100: 29, gramsPerPiece: 80 },
  limette: { kcalPer100: 30, gramsPerPiece: 60 },
  orange: { kcalPer100: 47, gramsPerPiece: 160 },
  himbeeren: { kcalPer100: 52 },
  erdbeeren: { kcalPer100: 32 },
  heidelbeeren: { kcalPer100: 57 },
  johannisbeeren: { kcalPer100: 56 },
  aprikose: { kcalPer100: 48, gramsPerPiece: 45 },
  zwetschgen: { kcalPer100: 46, gramsPerPiece: 35 },
  kirschen: { kcalPer100: 63 },
  rosinen: { kcalPer100: 299 },
  cranberrys: { kcalPer100: 308 },
  mohn: { kcalPer100: 525 },
  walnüsse: { kcalPer100: 654 },
  mandeln: { kcalPer100: 579 },
  haselnüsse: { kcalPer100: 628 },
  pinienkerne: { kcalPer100: 673 },
  sonnenblumenkerne: { kcalPer100: 584 },
  kürbiskerne: { kcalPer100: 559 },
  sesam: { kcalPer100: 573 },
  kokosraspel: { kcalPer100: 660 },

  // Flüssigkeiten, Saucen & Würzmittel
  wasser: { kcalPer100: 0 },
  gemüsebrühe: { kcalPer100: 5 },
  hühnerbrühe: { kcalPer100: 8 },
  rindsuppe: { kcalPer100: 10 },
  fischfond: { kcalPer100: 8 },
  gemüsebrühwürfel: { kcalPer100: 250, gramsPerPiece: 10 },
  hühnerbrühwürfel: { kcalPer100: 250, gramsPerPiece: 10 },
  weißwein: { kcalPer100: 72 },
  rotwein: { kcalPer100: 75 },
  sherry: { kcalPer100: 115 },
  rum: { kcalPer100: 231 },
  essig: { kcalPer100: 20 },
  apfelessig: { kcalPer100: 21 },
  rotweinessig: { kcalPer100: 20 },
  balsamico: { kcalPer100: 88 },
  zitronensaft: { kcalPer100: 22 },
  limettensaft: { kcalPer100: 25 },
  apfelsaft: { kcalPer100: 46 },
  orangensaft: { kcalPer100: 45 },
  'rote-rüben-saft': { kcalPer100: 36 },
  sojasoße: { kcalPer100: 53 },
  sojasauce: { kcalPer100: 53 },
  senf: { kcalPer100: 110 },
  estragonsenf: { kcalPer100: 110 },
  kren: { kcalPer100: 48 },
  tafelkren: { kcalPer100: 90 },
  ketchup: { kcalPer100: 112 },
  tomatenmark: { kcalPer100: 82 },
  paradeisermark: { kcalPer100: 82 },
  pesto: { kcalPer100: 400 },
  salz: { kcalPer100: 0 },
  meersalz: { kcalPer100: 0 },
  pfeffer: { kcalPer100: 0 },
  tabasco: { kcalPer100: 12 },
  zimt: { kcalPer100: 247 },
  zimtpulver: { kcalPer100: 247 },
  muskat: { kcalPer100: 525 },
  naturvanille: { kcalPer100: 288 },
  kreuzkümmel: { kcalPer100: 375 },
  paprikapulver: { kcalPer100: 282 },
  petersilie: { kcalPer100: 36, gramsPerPiece: 25 },
  schnittlauch: { kcalPer100: 30, gramsPerPiece: 20 },
  basilikum: { kcalPer100: 23, gramsPerPiece: 20 },
  dille: { kcalPer100: 43, gramsPerPiece: 20 },
  thymian: { kcalPer100: 101, gramsPerPiece: 5 },
  oregano: { kcalPer100: 265, gramsPerPiece: 5 },
  majoran: { kcalPer100: 271, gramsPerPiece: 5 },
  koriander: { kcalPer100: 23, gramsPerPiece: 20 },
  lorbeerblatt: { kcalPer100: 0 },
  zitronengras: { kcalPer100: 99, gramsPerPiece: 20 },
};

const ZERO_CALORIE_KEYWORDS = [
  'salz',
  'pfeffer',
  'wasser',
  'süßstoff',
  'streusüß',
  'natron',
  'lorbeer',
  'chili',
  'muskat',
  'zimt',
  'vanille',
  'paprikapulver',
  'kreuzkümmel',
  'kurkuma',
  'curry',
  'oregano',
  'thymian',
  'rosmarin',
  'majoran',
  'basilikum',
  'petersilie',
  'schnittlauch',
  'dill',
  'koriander',
  'tabasco',
];

const FALLBACK_KEYWORDS: Array<[string, CalorieEntry]> = [
  ['olivenöl', { kcalPer100: 884 }],
  ['öl', { kcalPer100: 884 }],
  ['butter', { kcalPer100: 741, gramsPerPiece: 10 }],
  ['margarine', { kcalPer100: 650 }],
  ['schokolade', { kcalPer100: 540 }],
  ['kuvertüre', { kcalPer100: 540 }],
  ['vollkornmehl', { kcalPer100: 339 }],
  ['mehl', { kcalPer100: 360 }],
  ['staubzucker', { kcalPer100: 400 }],
  ['puderzucker', { kcalPer100: 400 }],
  ['zucker', { kcalPer100: 400 }],
  ['honig', { kcalPer100: 304 }],
  ['marmelade', { kcalPer100: 250 }],
  ['schlagsahne', { kcalPer100: 300 }],
  ['obers', { kcalPer100: 250 }],
  ['sahne', { kcalPer100: 280 }],
  ['rahm', { kcalPer100: 200 }],
  ['topfen', { kcalPer100: 75 }],
  ['quark', { kcalPer100: 75 }],
  ['joghurt', { kcalPer100: 58 }],
  ['magermilch', { kcalPer100: 35 }],
  ['milch', { kcalPer100: 64 }],
  ['parmesan', { kcalPer100: 402 }],
  ['frischkäse', { kcalPer100: 240 }],
  ['käse', { kcalPer100: 350 }],
  ['speck', { kcalPer100: 350 }],
  ['schinken', { kcalPer100: 120 }],
  ['wurst', { kcalPer100: 280 }],
  ['faschiertes', { kcalPer100: 200 }],
  ['lachs', { kcalPer100: 208, gramsPerPiece: 160 }],
  ['fisch', { kcalPer100: 140 }],
  ['fleisch', { kcalPer100: 160 }],
  ['spaghetti', { kcalPer100: 355 }],
  ['nudeln', { kcalPer100: 355 }],
  ['reis', { kcalPer100: 350 }],
  ['nüsse', { kcalPer100: 620 }],
  ['mandeln', { kcalPer100: 579 }],
  ['kartoffel', { kcalPer100: 77, gramsPerPiece: 100 }],
  ['tomate', { kcalPer100: 18, gramsPerPiece: 100 }],
  ['paradeiser', { kcalPer100: 18, gramsPerPiece: 100 }],
  ['zwiebel', { kcalPer100: 40, gramsPerPiece: 80 }],
  ['knoblauch', { kcalPer100: 149, gramsPerPiece: 3 }],
  ['brühe', { kcalPer100: 5 }],
  ['fond', { kcalPer100: 8 }],
  ['wein', { kcalPer100: 74 }],
  ['essig', { kcalPer100: 22 }],
  ['saft', { kcalPer100: 45 }],
  ['sirup', { kcalPer100: 280 }],
];

export function lookupCalorieEntry(
  rawName: string,
  overrides: CalorieOverrideMap = {}
): { key: string; entry: CalorieEntry | null; isZeroCalorie: boolean } {
  const key = normalizeIngredientKey(rawName);
  const lower = rawName.toLowerCase();

  if (overrides[key]) {
    return { key, entry: overrides[key], isZeroCalorie: overrides[key].kcalPer100 === 0 };
  }
  if (key === 'backhefe' && overrides['hefe']) {
    return { key: 'hefe', entry: overrides['hefe'], isZeroCalorie: overrides['hefe'].kcalPer100 === 0 };
  }
  if (DEFAULT_CALORIE_DB[key]) {
    return { key, entry: DEFAULT_CALORIE_DB[key], isZeroCalorie: DEFAULT_CALORIE_DB[key].kcalPer100 === 0 };
  }

  for (const [kw, entry] of FALLBACK_KEYWORDS) {
    if (key.includes(kw) || lower.includes(kw)) {
      return { key, entry, isZeroCalorie: entry.kcalPer100 === 0 };
    }
  }

  if (ZERO_CALORIE_KEYWORDS.some((kw) => key.includes(kw) || lower.includes(kw))) {
    return { key, entry: { kcalPer100: 0 }, isZeroCalorie: true };
  }

  return { key, entry: null, isZeroCalorie: false };
}

function estimateGramsFromUnit(
  quantity: number,
  unit: string,
  entry: CalorieEntry | null
): number | null {
  const u = unit
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/^(?:geh|gehäuft|gehäufter|gehäufte|gestr|gestrichen|gestrichener|gestrichene|kl|kleine|kleiner|gr|große|großer)\s+/i, '');

  if (u === 'g' || u === 'gr' || u === 'gramm' || u === 'ml') return quantity;
  if (u === 'dag' || u === 'dkg') return quantity * 10;
  if (u === 'kg' || u === 'l' || u === 'liter') return quantity * 1000;
  if (u === 'dl') return quantity * 100;
  if (u === 'cl') return quantity * 10;
  if (u === 'el' || u === 'esslöffel') return quantity * 15;
  if (u === 'tl' || u === 'teelöffel') return quantity * 5;
  if (u === 'tasse' || u === 'tassen') return quantity * 150;
  if (u === 'becher') return quantity * 200;
  if (u === 'glas' || u === 'gläser') return quantity * 200;
  if (u === 'prise' || u === 'pr' || u === 'msp' || u === 'messerspitze') return 0;
  if (u === 'spritzer' || u === 'schuss' || u === 'tropfen') return quantity * 5;

  const pieceUnits = new Set([
    '',
    'stück',
    'stk',
    'st',
    'zehe',
    'zehen',
    'scheibe',
    'scheiben',
    'blatt',
    'blätter',
    'dose',
    'dosen',
    'pck',
    'pkg',
    'packung',
    'packerl',
    'würfel',
    'bund',
    'zweig',
    'zweige',
    'stange',
    'stangen',
    'rispe',
    'rispen',
    'fladen',
    'kugel',
    'kugeln',
  ]);

  if (pieceUnits.has(u) && entry?.gramsPerPiece && entry.gramsPerPiece > 0) {
    return quantity * entry.gramsPerPiece;
  }

  return null;
}

export function calculateIngredientCalories(
  ing: Ingredient,
  overrides: CalorieOverrideMap = {}
): IngredientCalorieResult {
  const parts = splitIngredientParts(ing);
  const nameForLookup = parts.name || ing.name;
  const { key, entry, isZeroCalorie } = lookupCalorieEntry(nameForLookup, overrides);

  if (isZeroCalorie) {
    return { key, kcal: 0, gramsUsed: 0, entry, isZeroCalorie: true };
  }

  let qty = ing.quantity;
  if (qty === undefined && parts.qtyText) {
    const parsedNum = Number.parseFloat(parts.qtyText.replace(',', '.'));
    if (Number.isFinite(parsedNum)) qty = parsedNum;
  }
  if (qty === undefined || !Number.isFinite(qty) || qty <= 0) {
    return { key, kcal: null, gramsUsed: null, entry, isZeroCalorie: false };
  }

  const grams = estimateGramsFromUnit(qty, parts.unit ?? ing.unit ?? '', entry);
  if (grams === null || !entry) {
    return { key, kcal: null, gramsUsed: grams, entry, isZeroCalorie: false };
  }

  return {
    key,
    kcal: Math.round((grams / 100) * entry.kcalPer100),
    gramsUsed: Math.round(grams),
    entry,
    isZeroCalorie: false,
  };
}

const PIECE_CATEGORIES = new Set([
  'cat-sub-torte-kuchen-strudel',
  'cat-sub-kekse',
  'cat-sub-muffin',
  'cat-sub-brot',
]);

const MAIN_DISH_CATEGORIES = new Set([
  'cat-main-hauptgerichte',
  'cat-sub-hauptspeise',
  'cat-sub-fleisch',
  'cat-sub-gemuesegericht',
  'cat-sub-hausmannskost',
  'cat-sub-fisch',
]);

const DESSERT_BAKING_CATEGORIES = new Set([
  'cat-main-backen',
  'cat-main-dessert',
  'cat-main-getraenke',
  'cat-sub-torte-kuchen-strudel',
  'cat-sub-kekse',
  'cat-sub-muffin',
  'cat-sub-brot',
  'cat-sub-dessert',
  'cat-sub-suessspeise',
  'cat-sub-eis',
  'cat-sub-getraenk',
  'cat-sub-saft',
  'cat-sub-likoer',
]);

function detectYield(recipe: Recipe): { divisor: number; unitLabel: 'P.' | 'Stk.' } {
  const yieldStr =
    recipe.yieldText ||
    recipe.originalIngredients?.split(/\r?\n/)[0] ||
    '';

  const pieceMatch = yieldStr.match(
    /(\d+)\s*(?:stück|stk\.?|st\.?|scheiben|muffins|waffeln|krapferl|schnitten|kekse|fladen)/i
  );
  if (pieceMatch) {
    const n = Number.parseInt(pieceMatch[1], 10);
    if (n > 0) return { divisor: n, unitLabel: 'Stk.' };
  }

  const portionMatch = yieldStr.match(/(\d+)\s*(?:portion|portionen|pers\.?|personen|p\.?)/i);
  if (portionMatch) {
    const n = Number.parseInt(portionMatch[1], 10);
    if (n > 0) return { divisor: n, unitLabel: 'P.' };
  }

  const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : 4;
  if (PIECE_CATEGORIES.has(recipe.categoryId) && servings >= 6) {
    return { divisor: servings, unitLabel: 'Stk.' };
  }

  return { divisor: servings, unitLabel: 'P.' };
}

function getTrafficLight(perUnitKcal: number, categoryId: string): CalorieTrafficLight {
  if (MAIN_DISH_CATEGORIES.has(categoryId)) {
    if (perUnitKcal < 450) return 'green';
    if (perUnitKcal <= 700) return 'yellow';
    return 'red';
  }
  if (DESSERT_BAKING_CATEGORIES.has(categoryId)) {
    if (perUnitKcal < 180) return 'green';
    if (perUnitKcal <= 320) return 'yellow';
    return 'red';
  }
  // Suppen, Vorspeisen, Salate, Beilagen, Snacks, Sonstiges
  if (perUnitKcal < 250) return 'green';
  if (perUnitKcal <= 450) return 'yellow';
  return 'red';
}

export function calculateRecipeCalories(
  recipe: Recipe,
  overrides: CalorieOverrideMap = {}
): RecipeCalorieResult | null {
  if (!recipe.ingredients || recipe.ingredients.length === 0) return null;

  let totalKcal = 0;
  let counted = 0;
  let relevantTotal = 0;

  for (const ing of recipe.ingredients) {
    // Yield-Zeilen wie "ergibt 4 Portionen" ignorieren
    if (/^(?:ergibt|für)\s+\d+/i.test(ing.name.trim())) continue;
    const res = calculateIngredientCalories(ing, overrides);
    if (res.isZeroCalorie) continue;
    relevantTotal += 1;
    if (res.kcal !== null) {
      totalKcal += res.kcal;
      counted += 1;
    }
  }

  if (counted === 0 || totalKcal <= 0) return null;

  const { divisor, unitLabel } = detectYield(recipe);
  const perUnitKcal = Math.round(totalKcal / divisor);
  const trafficLight = getTrafficLight(perUnitKcal, recipe.categoryId);

  return {
    totalKcal: Math.round(totalKcal),
    perUnitKcal,
    unitLabel,
    divisor,
    countedIngredients: counted,
    totalIngredients: relevantTotal,
    isEstimate: counted < relevantTotal,
    trafficLight,
  };
}
