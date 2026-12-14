import * as XLSX from 'xlsx';
import type {
  Diet,
  Equipment,
  Ingredient,
  OvenMode,
  OvenTemperature,
  Recipe,
  Source,
  Step,
  Tag,
} from './model.ts';
import {
  KITCHEN_SYNONYMS,
  PERSON_OCCASION_LEGEND,
  UNIT_FACTORS,
  mapLegacyCategory,
} from './taxonomy.ts';

export interface RawImportRow {
  rowNumber: number;
  createdAtRaw?: string;
  updatedAtRaw?: string;
  titleRaw?: string;
  categoryRaw?: string;
  ingredientsRaw?: string;
  instructionsRaw?: string;
  notesRaw?: string;
  sourceRaw?: string;
  legacyIdRaw?: string;
  externalIdRaw?: string;
  sourceDateRaw?: string;
  cookedForRaw?: string;
  printInfoRaw?: string;
  ratingRaw?: string;
}

export type ImportClassification = 'published' | 'draft' | 'excluded' | 'quarantine';
export type ImportDiffAction = 'new' | 'unchanged' | 'updated' | 'duplicate_candidate' | 'excluded' | 'quarantine';

export interface ImportRowResult {
  rowNumber: number;
  classification: ImportClassification;
  diffAction: ImportDiffAction;
  reason?: string;
  warnings: string[];
  recipe?: Recipe;
  existingRecipeId?: string;
  raw: RawImportRow;
}

export interface ImportDryRunReport {
  fileName: string;
  fileHash: string;
  analyzedAt: string;
  totalRows: number;
  publishedCount: number;
  draftCount: number;
  excludedCount: number;
  quarantineCount: number;
  newCount: number;
  unchangedCount: number;
  updatedCount: number;
  duplicatePairs: Array<{ title: string; rowNumbers: number[]; externalIds: Array<number | undefined> }>;
  rows: ImportRowResult[];
}

function deterministicUuid(seed: string): string {
  // FNV-1a based deterministic UUID v4-shaped identifier for idempotent imports
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (c ^ 0x55), 0x27d4eb2f) >>> 0;
  }
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  const s = hex(h1) + hex(h2) + hex(h3) + hex(h4);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

export function computeContentHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function cleanNewlines(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(/_x000A_/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

export function slugify(text: string, externalId?: number): string {
  const base = text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return externalId ? `${externalId}-${base || 'rezept'}` : base || 'rezept';
}

export function parseViennaDate(raw: string | undefined): string {
  if (!raw) return new Date().toISOString();
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (m) {
    const [, d, mo, y, h = '00', min = '00'] = m;
    const pad = (v: string) => v.padStart(2, '0');
    return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(min)}:00+01:00`;
  }
  const iso = Date.parse(trimmed);
  return Number.isNaN(iso) ? new Date().toISOString() : new Date(iso).toISOString();
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 0.333,
  '⅔': 0.667,
  '⅛': 0.125,
};

function parseQuantityNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(',', '.');
  if (UNICODE_FRACTIONS[trimmed] !== undefined) return UNICODE_FRACTIONS[trimmed];
  const mixed = trimmed.match(/^(\d+)\s*([¼½¾⅓⅔⅛])$/);
  if (mixed) return Number(mixed[1]) + (UNICODE_FRACTIONS[mixed[2]] ?? 0);
  const frac = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac && Number(frac[2]) !== 0) return Math.round((Number(frac[1]) / Number(frac[2])) * 1000) / 1000;
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

export function normalizeIngredientName(name: string): string {
  const lower = name.toLowerCase();
  const synonyms = new Set<string>();
  for (const [term, syns] of KITCHEN_SYNONYMS) {
    if (lower.includes(term)) {
      syns.forEach((s) => synonyms.add(s));
    }
    for (const s of syns) {
      if (lower.includes(s)) synonyms.add(term);
    }
  }
  return Array.from(synonyms).join(' ');
}

export function parseIngredientsBlock(
  recipeId: string,
  rawText: string
): {
  ingredients: Ingredient[];
  extractedUrl?: string;
  extractedServings?: number;
  extractedYieldText?: string;
  extractedTip?: string;
} {
  const cleaned = cleanNewlines(rawText);
  if (!cleaned) return { ingredients: [] };

  let extractedUrl: string | undefined;
  let extractedServings: number | undefined;
  let extractedYieldText: string | undefined;
  const tipLines: string[] = [];
  let inTip = false;
  let currentGroup: string | undefined;
  const ingredients: Ingredient[] = [];

  const lines = cleaned.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Extract URL if present
    const urlMatch = line.match(/https?:\/\/[^\s)]+|(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/[^\s)]+/i);
    if (urlMatch && !extractedUrl) {
      const candidate = urlMatch[0].startsWith('http') ? urlMatch[0] : `https://${urlMatch[0]}`;
      extractedUrl = candidate;
      if (line.replace(urlMatch[0], '').trim().length < 5) continue;
    }

    // Check Tipp: block
    if (/^tipp\s*:/i.test(line)) {
      inTip = true;
      const rest = line.replace(/^tipp\s*:\s*/i, '').trim();
      if (rest) tipLines.push(rest);
      continue;
    }
    if (inTip) {
      tipLines.push(line);
      continue;
    }

    // Skip legacy "nicht im Access" markers completely
    if (/nicht\s*im\s*access/i.test(line)) {
      continue;
    }

    // Move legacy cooking dates ("10.12.97", "00") and note lines ("Statt ... -> ...") to notes instead of ingredients
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(line) || /^\d{2}$/.test(line) || /^statt\s+/i.test(line) || /->|=>/.test(line)) {
      tipLines.push(line);
      continue;
    }

    // Check header line like "Zutaten für 4 Portionen:(für 3 Stück)" or standalone "8 Portionen:" / "für 6 Personen"
    const portionsMatch = line.match(
      /^(?:zutaten\s+)?(?:für\s+)?(\d+(?:[.,]\d+)?)\s*(portionen?|personen?)\s*:?(.*)$/i
    );
    if (portionsMatch) {
      const pNum = Number(portionsMatch[1].replace(',', '.'));
      const extraYield = portionsMatch[3]?.replace(/[()]/g, '').trim();
      if (extraYield) {
        extractedYieldText = extraYield;
        const stueckMatch = extraYield.match(/für\s+(\d+)\s+stück/i);
        if (stueckMatch) extractedServings = Number(stueckMatch[1]);
      }
      if (!extractedServings && pNum > 0) extractedServings = pNum;
      continue;
    }

    // Group heading like "Teig:" or "Für die Füllung:"
    if (/:$/.test(line) && line.length <= 45 && !/\d/.test(line)) {
      currentGroup = line.replace(/:$/, '').trim();
      continue;
    }

    // Parse optional approx prefix (~ / ca.) + quantity + unit + name (e.g. "~300g passierten TK Spinat")
    const ingMatch = line.match(
      /^(?:~|ca\.?\s*)?(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?|\d+\s*\/\s*\d+|[¼½¾⅓⅔⅛]|\d+\s*[¼½¾⅓⅔⅛])\s*(dag|kg|ml|el|tl|stk|stück|pck|pkg|packung|prise|tasse|würfel|becher|dose|g|l|p)?\.?\s+(.+)$/i
    );

    const pos = ingredients.length;
    if (ingMatch) {
      const [, qtyRaw, unitRaw, restName] = ingMatch;
      const unitKey = unitRaw?.toLowerCase();
      const canonicalUnit = unitKey ? UNIT_FACTORS[unitKey]?.canonical : undefined;
      const qtyNum = qtyRaw.includes('-') ? undefined : parseQuantityNumber(qtyRaw);
      ingredients.push({
        id: deterministicUuid(`${recipeId}:ing:${pos}`),
        recipeId,
        position: pos,
        group: currentGroup,
        quantity: qtyNum,
        unit: canonicalUnit,
        displayQuantity: `${qtyRaw}${unitRaw ? ` ${unitRaw}` : ''}`.trim(),
        name: restName.trim(),
        optional: /optional|nach geschmack|ev\.?\s*etwas/i.test(line),
        normalizedName: normalizeIngredientName(restName),
      });
    } else {
      ingredients.push({
        id: deterministicUuid(`${recipeId}:ing:${pos}`),
        recipeId,
        position: pos,
        group: currentGroup,
        name: line,
        optional: /optional|nach geschmack|ev\.?\s*etwas/i.test(line),
        normalizedName: normalizeIngredientName(line),
      });
    }
  }

  return {
    ingredients,
    extractedUrl,
    extractedServings,
    extractedYieldText,
    extractedTip: tipLines.length > 0 ? tipLines.join('\n') : undefined,
  };
}

export function extractStepDurationSuggestion(text: string): number | undefined {
  const minMatch = text.match(/(\d+)\s*(?:-\s*\d+\s*)?(?:minuten?|min\.?)\b/i);
  if (minMatch) return Number(minMatch[1]) * 60;
  const hourMatch = text.match(/(\d+)\s*(?:-\s*\d+\s*)?(?:stunden?|std\.?)\b/i);
  if (hourMatch) return Number(hourMatch[1]) * 3600;
  return undefined;
}

export function extractOvenTemperature(text: string): OvenTemperature | undefined {
  const m = text.match(/(\d{2,3})\s*(?:°\s*C|Grad)(?:\s+(Ober-\/Unterhitze|Umluft|Grill))?/i);
  if (!m) return undefined;
  const celsius = Number(m[1]);
  if (celsius < 50 || celsius > 320) return undefined;
  const modeRaw = m[2]?.toLowerCase();
  let mode: OvenMode | undefined;
  if (modeRaw?.includes('uml')) mode = 'Umluft';
  else if (modeRaw?.includes('ober')) mode = 'Ober-/Unterhitze';
  else if (modeRaw?.includes('grill')) mode = 'Grill';
  else if (/umluft/i.test(text)) mode = 'Umluft';
  else if (/ober-\/?unterhitze/i.test(text)) mode = 'Ober-/Unterhitze';
  return { celsius, mode, raw: m[0] };
}

export function parseStepsBlock(recipeId: string, rawText: string): Step[] {
  const cleaned = cleanNewlines(rawText);
  if (!cleaned) return [];
  const rawParagraphs = cleaned
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => Boolean(p) && !/^\s*nicht\s*im\s*access(?:\s*\d+)?\s*$/i.test(p));

  return rawParagraphs.map((text, idx) => ({
    id: deterministicUuid(`${recipeId}:step:${idx}`),
    recipeId,
    position: idx,
    text,
    durationSuggestionSeconds: extractStepDurationSuggestion(text),
    temperature: extractOvenTemperature(text),
    equipment: [],
  }));
}

function extractTitleAndParen(rawTitle: string): { title: string; parenCode?: string } {
  const trimmed = rawTitle.trim().replace(/\s{2,}/g, ' ');
  const m = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (m) {
    return { title: m[1].trim(), parenCode: m[2].trim() };
  }
  return { title: trimmed };
}

function parseNotesAndLegacyFlags(rawNotes: string | undefined): {
  notes?: string;
  legacyFlags: string[];
  extractedUrl?: string;
  extractedAuthor?: string;
} {
  if (!rawNotes) return { legacyFlags: [] };
  const cleaned = cleanNewlines(rawNotes);
  const legacyFlags: string[] = [];
  let text = cleaned;

  if (/kein\s+ausdruck/i.test(text)) {
    legacyFlags.push('printExcluded');
    text = text.replace(/,?\s*kein\s+ausdruck/gi, '');
  }
  if (/nicht\s+im\s+access/i.test(text)) {
    legacyFlags.push('notInAccess');
    text = text.replace(/,?\s*nicht\s+im\s+access/gi, '');
  }
  if (/^\s*internet\s*,?\s*$/i.test(text)) {
    text = '';
  } else {
    text = text.replace(/\binternet\s*,?\s*/gi, '');
  }

  let extractedAuthor: string | undefined;
  const authorMatch = text.match(/verfasser\s*:\s*([^\n,]+)/i);
  if (authorMatch) {
    extractedAuthor = authorMatch[1].trim();
  }

  let extractedUrl: string | undefined;
  const urlMatch = text.match(/https?:\/\/[^\s)]+/i);
  if (urlMatch) extractedUrl = urlMatch[0];

  const finalNotes = text.replace(/^[\s,-]+|[\s,-]+$/g, '').trim();
  return {
    notes: finalNotes || undefined,
    legacyFlags,
    extractedUrl,
    extractedAuthor,
  };
}

function extractEquipmentAndDiets(fullText: string): { equipment: Equipment[]; diets: Diet[] } {
  const equipment: Equipment[] = [];
  const diets: Diet[] = [];
  if (/dampfgarer/i.test(fullText)) equipment.push('Dampfgarer');
  if (/kelomat|schnellkochtopf/i.test(fullText)) equipment.push('Schnellkochtopf');
  if (/thermomix/i.test(fullText)) equipment.push('Thermomix');
  if (/küchenmaschine/i.test(fullText)) equipment.push('Küchenmaschine');
  if (/gusseisenpfanne|pfanne/i.test(fullText)) equipment.push('Pfanne');

  if (/\bvegan\b/i.test(fullText)) diets.push('vegan');
  if (/\bvegetarisch\b/i.test(fullText)) diets.push('vegetarisch');
  if (/\bglutenfrei\b/i.test(fullText)) diets.push('glutenfrei');
  if (/\blaktosefrei\b/i.test(fullText)) diets.push('laktosefrei');
  return { equipment, diets };
}

function findCol(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/:$/, ''));
  for (const cand of candidates) {
    const idx = normalized.indexOf(cand.toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseXlsxBuffer(buffer: ArrayBuffer | Uint8Array): RawImportRow[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const sheet = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<Array<string | number | undefined>>(sheet, {
    header: 1,
    defval: undefined,
    raw: false,
  });

  if (matrix.length < 2) return [];
  const headers = (matrix[0] || []).map((h) => String(h ?? ''));

  const idxCreated = findCol(headers, ['erstellungsdatum']);
  const idxUpdated = findCol(headers, ['änderungsdatum']);
  const idxTitle = findCol(headers, ['rezeptname']);
  const idxCategory = findCol(headers, ['kategorie']);
  const idxIngredients = findCol(headers, ['zutaten']);
  const idxInstructions = findCol(headers, ['zubereitung']);
  const idxNotes = findCol(headers, ['bemerkung']);
  const idxSource = findCol(headers, ['quellen', 'quelle']);
  const idxLegacyId = findCol(headers, ['rznr']);
  const idxExternalId = findCol(headers, ['rezeptnummer neu']);
  const idxSourceDate = findCol(headers, ['rezept urspr. vom']);
  const idxCookedFor = findCol(headers, ['gekocht für']);
  const idxPrintInfo = findCol(headers, ['druckinfo']);
  const idxRating = findCol(headers, ['wertung']);

  const rows: RawImportRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    if (!r || r.every((v) => v === undefined || String(v).trim() === '')) continue;
    const str = (idx: number) => (idx >= 0 && r[idx] !== undefined ? String(r[idx]) : undefined);
    rows.push({
      rowNumber: i + 1,
      createdAtRaw: str(idxCreated),
      updatedAtRaw: str(idxUpdated),
      titleRaw: str(idxTitle),
      categoryRaw: str(idxCategory),
      ingredientsRaw: str(idxIngredients),
      instructionsRaw: str(idxInstructions),
      notesRaw: str(idxNotes),
      sourceRaw: str(idxSource),
      legacyIdRaw: str(idxLegacyId),
      externalIdRaw: str(idxExternalId),
      sourceDateRaw: str(idxSourceDate),
      cookedForRaw: str(idxCookedFor),
      printInfoRaw: str(idxPrintInfo),
      ratingRaw: str(idxRating),
    });
  }
  return rows;
}

export function analyzeImport(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  existingRecipes: Recipe[] = []
): ImportDryRunReport {
  const rawRows = parseXlsxBuffer(buffer);
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const fileHash = computeContentHash(Array.from(bytes.slice(0, 4096)).join(',') + ':' + bytes.length);

  const existingByExternalId = new Map<number, Recipe>();
  const existingByTitle = new Map<string, Recipe>();
  for (const rec of existingRecipes) {
    if (rec.externalId !== undefined) existingByExternalId.set(rec.externalId, rec);
    existingByTitle.set(rec.title.trim().toLowerCase(), rec);
  }

  const results: ImportRowResult[] = [];
  const titleOccurrences = new Map<string, ImportRowResult[]>();

  let publishedCount = 0;
  let draftCount = 0;
  let excludedCount = 0;
  let quarantineCount = 0;
  let newCount = 0;
  let unchangedCount = 0;
  let updatedCount = 0;

  for (const raw of rawRows) {
    const rawTitle = (raw.titleRaw ?? '').trim();
    const rawCat = (raw.categoryRaw ?? '').trim();
    const cleanedIngredients = cleanNewlines(raw.ingredientsRaw);
    const cleanedInstructions = cleanNewlines(raw.instructionsRaw);

    // Exclusion check (URS 3.5)
    if (rawCat.toLowerCase() === 'anleitung' || (cleanedIngredients.length === 0 && cleanedInstructions.length === 0)) {
      excludedCount++;
      results.push({
        rowNumber: raw.rowNumber,
        classification: 'excluded',
        diffAction: 'excluded',
        reason: rawCat.toLowerCase() === 'anleitung' ? 'Dokumentationszeile (Anleitung)' : 'Leerer Platzhalter ohne Inhalt',
        warnings: [],
        raw,
      });
      continue;
    }

    if (!rawTitle) {
      quarantineCount++;
      results.push({
        rowNumber: raw.rowNumber,
        classification: 'quarantine',
        diffAction: 'quarantine',
        reason: 'Fehlender Rezeptname',
        warnings: [],
        raw,
      });
      continue;
    }

    const categoryId = mapLegacyCategory(rawCat);
    if (!categoryId) {
      quarantineCount++;
      results.push({
        rowNumber: raw.rowNumber,
        classification: 'quarantine',
        diffAction: 'quarantine',
        reason: `Unbekannte Kategorie: ${rawCat}`,
        warnings: [],
        raw,
      });
      continue;
    }

    const isComplete = cleanedIngredients.length >= 10 && cleanedInstructions.length >= 20;
    const status = isComplete ? 'published' : 'draft';
    if (isComplete) publishedCount++;
    else draftCount++;

    const externalId = raw.externalIdRaw ? Number(raw.externalIdRaw) : undefined;
    const recipeId = deterministicUuid(externalId ? `ext:${externalId}` : `row:${raw.rowNumber}:${rawTitle}`);
    const { title, parenCode } = extractTitleAndParen(rawTitle);
    const ingParsed = parseIngredientsBlock(recipeId, raw.ingredientsRaw ?? '');
    const steps = parseStepsBlock(recipeId, raw.instructionsRaw ?? '');
    const notesParsed = parseNotesAndLegacyFlags(raw.notesRaw);

    const warnings: string[] = [];
    if (!isComplete) {
      warnings.push(
        cleanedIngredients.length < 10 ? 'Zutaten fehlen oder unvollständig' : 'Zubereitung fehlt oder zu kurz'
      );
    }

    // Tags
    const tags: Tag[] = [];
    if (rawCat) {
      tags.push({
        id: deterministicUuid(`tag:orig:${rawCat}`),
        name: rawCat,
        kind: 'originalkategorie',
        confirmed: true,
      });
    }

    // Source & person/occasion tags
    let source: Source | undefined;
    const rawSourceName = raw.sourceRaw?.trim();
    const sourceUrl = ingParsed.extractedUrl ?? notesParsed.extractedUrl;
    if (rawSourceName) {
      const isUrl = /^https?:\/\//i.test(rawSourceName);
      let displayName = rawSourceName;
      if (isUrl) {
        try {
          displayName = new URL(rawSourceName).hostname.replace(/^www\./, '');
        } catch {
          displayName = rawSourceName;
        }
      }
      source = {
        id: deterministicUuid(`src:${displayName}`),
        type: /^tv\b|^wdr\b/i.test(displayName)
          ? 'tv'
          : /kochbuch/i.test(displayName)
            ? 'book'
            : sourceUrl || isUrl
              ? 'website'
              : 'book',
        name: displayName,
        author: notesParsed.extractedAuthor,
        url: isUrl ? rawSourceName : sourceUrl,
      };
    } else if (sourceUrl) {
      let host = 'Website';
      try {
        host = new URL(sourceUrl).hostname.replace(/^www\./, '');
      } catch {
        // ignore invalid url
      }
      source = {
        id: deterministicUuid(`src:${sourceUrl}`),
        type: 'website',
        name: host,
        author: notesParsed.extractedAuthor,
        url: sourceUrl,
      };
    } else if (parenCode) {
      const legend = PERSON_OCCASION_LEGEND[parenCode.toUpperCase()];
      if (legend?.kind === 'quelle') {
        source = {
          id: deterministicUuid(`src:${legend.label}`),
          type: legend.label === 'TV' || legend.label === 'TV Gusto' ? 'tv' : legend.label === 'Kochbuch' ? 'book' : 'website',
          name: legend.label,
        };
      } else {
        tags.push({
          id: deterministicUuid(`tag:paren:${parenCode}`),
          name: legend ? legend.label : parenCode,
          kind: legend?.kind === 'anlass' ? 'anlass' : 'person',
          rawCode: parenCode,
          confirmed: legend?.confirmed ?? false,
        });
      }
    }

    if (raw.cookedForRaw) {
      const codes = raw.cookedForRaw
        .split(/[,;]+/)
        .map((c) => c.trim())
        .filter(Boolean);
      for (const code of codes) {
        const legend = PERSON_OCCASION_LEGEND[code.toUpperCase()];
        tags.push({
          id: deterministicUuid(`tag:cf:${code}`),
          name: legend ? legend.label : code,
          kind: legend?.kind === 'anlass' ? 'anlass' : 'person',
          rawCode: code,
          confirmed: legend?.confirmed ?? false,
        });
      }
    }

    const ratingNum = raw.ratingRaw ? Number(raw.ratingRaw) : 0;
    const rating = ratingNum >= 1 && ratingNum <= 5 ? ratingNum : undefined;
    const combinedNotes = [notesParsed.notes, ingParsed.extractedTip ? `Tipp: ${ingParsed.extractedTip}` : undefined]
      .filter(Boolean)
      .join('\n\n');

    const fullText = `${title}\n${cleanedIngredients}\n${cleanedInstructions}\n${combinedNotes}`;
    const { equipment, diets } = extractEquipmentAndDiets(fullText);
    const ovenTemperature = steps.find((s) => s.temperature)?.temperature;

    const contentHash = computeContentHash(
      `${title}|${categoryId}|${cleanedIngredients}|${cleanedInstructions}|${combinedNotes}|${rating ?? ''}`
    );

    const recipe: Recipe = {
      id: recipeId,
      externalId: Number.isFinite(externalId) ? externalId : undefined,
      legacyId: raw.legacyIdRaw?.trim() || undefined,
      slug: slugify(title, Number.isFinite(externalId) ? externalId : undefined),
      title,
      status,
      categoryId,
      legacyCategory: rawCat,
      servings: ingParsed.extractedServings,
      yieldText: ingParsed.extractedYieldText,
      diets,
      allergens: [],
      equipment,
      ovenTemperature,
      sourceId: source?.id,
      source,
      sourceDate: raw.sourceDateRaw ? parseViennaDate(raw.sourceDateRaw).slice(0, 10) : undefined,
      rating,
      ratingAverage: rating,
      ratingCount: rating ? 1 : 0,
      cookedCount: 0,
      language: 'de',
      notes: combinedNotes || undefined,
      legacyFlags: notesParsed.legacyFlags,
      originalIngredients: cleanedIngredients,
      originalInstructions: cleanedInstructions,
      contentHash,
      similarToIds: [],
      duplicateCandidateIds: [],
      ingredients: ingParsed.ingredients,
      steps,
      tags,
      version: 1,
      createdAt: parseViennaDate(raw.createdAtRaw),
      updatedAt: parseViennaDate(raw.updatedAtRaw),
    };

    // Incremental Re-Import Diffing against existingRecipes (FR-405, FR-407)
    let diffAction: ImportDiffAction = 'new';
    let existingRecipeId: string | undefined;
    if (recipe.externalId !== undefined && existingByExternalId.has(recipe.externalId)) {
      const existing = existingByExternalId.get(recipe.externalId)!;
      existingRecipeId = existing.id;
      if (existing.contentHash === recipe.contentHash) {
        diffAction = 'unchanged';
        unchangedCount++;
      } else {
        diffAction = 'updated';
        updatedCount++;
      }
    } else if (existingByTitle.has(rawTitle.toLowerCase())) {
      const existing = existingByTitle.get(rawTitle.toLowerCase())!;
      existingRecipeId = existing.id;
      diffAction = existing.contentHash === recipe.contentHash ? 'unchanged' : 'duplicate_candidate';
      if (diffAction === 'unchanged') unchangedCount++;
      else newCount++;
    } else {
      newCount++;
    }

    const rowRes: ImportRowResult = {
      rowNumber: raw.rowNumber,
      classification: status,
      diffAction,
      warnings,
      recipe,
      existingRecipeId,
      raw,
    };
    results.push(rowRes);

    const titleKey = rawTitle.toLowerCase();
    const list = titleOccurrences.get(titleKey) ?? [];
    list.push(rowRes);
    titleOccurrences.set(titleKey, list);
  }

  // Mark intra-file duplicate pairs (URS 3.9: 11 pairs)
  const duplicatePairs: ImportDryRunReport['duplicatePairs'] = [];
  for (const [titleKey, list] of titleOccurrences.entries()) {
    if (list.length > 1) {
      duplicatePairs.push({
        title: list[0].raw.titleRaw?.trim() ?? titleKey,
        rowNumbers: list.map((x) => x.rowNumber),
        externalIds: list.map((x) => x.recipe?.externalId),
      });
      for (const item of list) {
        if (!item.recipe) continue;
        item.recipe.duplicateCandidateIds = list
          .filter((other) => other.recipe && other.recipe.id !== item.recipe!.id)
          .map((other) => other.recipe!.id);
      }
    }
  }

  return {
    fileName,
    fileHash,
    analyzedAt: new Date().toISOString(),
    totalRows: rawRows.length,
    publishedCount,
    draftCount,
    excludedCount,
    quarantineCount,
    newCount,
    unchangedCount,
    updatedCount,
    duplicatePairs,
    rows: results,
  };
}
