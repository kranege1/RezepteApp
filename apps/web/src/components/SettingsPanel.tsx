import { useMemo, useRef, useState } from 'react';
import { BookOpen, Globe, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import type { Recipe } from '@rezepte/shared';
import {
  applyUnitReplacements,
  buildIngredientSearchTerm,
  deleteIngredientFromRecipes,
  findUnitUnificationSuggestions,
  isNonIngredientMetadata,
  migrateIngredientsToSchema,
  normalizeIngredientKey,
  renameIngredientInRecipes,
  splitIngredientParts,
  type IngredientMigrationSummary,
} from '../utils/ingredientHelper';
import { collectSourceGroups, setCustomSourceLabel } from '../utils/sources';
import { lookupCalorieEntry, type CalorieEntry, type CalorieOverrideMap } from '../utils/calorieHelper';
import type { CloudStatus } from '../utils/cloudSync';
import { getSavedHouseholdPin, setSavedHouseholdPin } from '../utils/cloudSync';

export const DEFAULT_UNITS = [
  'g',
  'dag',
  'kg',
  'ml',
  'l',
  'EL',
  'TL',
  'Stück',
  'Prise',
  'Pkg.',
  'Pck.',
  'Becher',
  'Tasse',
  'Dose',
  'Glas',
  'Bund',
  'Zweig',
  'Zehe',
  'Scheibe',
  'Handvoll',
  'Spritzer',
  'Schuss',
];

const UNITS_STORAGE_KEY = 'rezepte_managed_units';

export function loadManagedUnits(): string[] {
  try {
    const raw = localStorage.getItem(UNITS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return [...DEFAULT_UNITS];
}

export function saveManagedUnits(units: string[]) {
  localStorage.setItem(UNITS_STORAGE_KEY, JSON.stringify(units));
}

interface SettingsPanelProps {
  recipes: Recipe[];
  iconByIngKey: Map<string, string>;
  units: string[];
  onUpdateUnits: (next: string[]) => void;
  onMigrateIngredients: (updatedRecipes: Recipe[]) => Promise<void>;
  onSearchIngredientIcon: (ingName: string) => void;
  onDeleteIngredientIcon: (key: string) => Promise<void>;
  onShowIngredientRecipes: (ingKey: string, label: string) => void;
  onSourcesChanged: () => void;
  calorieOverrides: CalorieOverrideMap;
  onUpdateCalorieOverride: (key: string, entry: CalorieEntry | null) => Promise<void>;
  cloudStatus: CloudStatus;
  onSyncCloud: () => Promise<void>;
  isOnline: boolean;
}

export function SettingsPanel({
  recipes,
  iconByIngKey,
  units,
  onUpdateUnits,
  onMigrateIngredients,
  onSearchIngredientIcon,
  onDeleteIngredientIcon,
  onShowIngredientRecipes,
  onSourcesChanged,
  calorieOverrides,
  onUpdateCalorieOverride,
  cloudStatus,
  onSyncCloud,
  isOnline,
}: SettingsPanelProps) {
  const [section, setSection] = useState<'units' | 'ingredients' | 'sources' | 'other'>('units');
  const [newUnit, setNewUnit] = useState('');
  const [ingQuery, setIngQuery] = useState('');
  const [ingFilter, setIngFilter] = useState<'all' | 'with_icon' | 'without_icon'>('all');
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editingSourceName, setEditingSourceName] = useState('');
  const [pinDraft, setPinDraft] = useState(() => getSavedHouseholdPin());
  const [pinSavedMsg, setPinSavedMsg] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrationReport, setMigrationReport] = useState<IngredientMigrationSummary | null>(null);
  const [unifyMsg, setUnifyMsg] = useState<string | null>(null);
  const [manualFromUnit, setManualFromUnit] = useState('');
  const [manualToUnit, setManualToUnit] = useState('');
  const [zoomedIngKey, setZoomedIngKey] = useState<string | null>(null);
  const [renamingIngKey, setRenamingIngKey] = useState<string | null>(null);
  const [renamingIngName, setRenamingIngName] = useState('');
  const [ingRenameMsg, setIngRenameMsg] = useState<string | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const unitSuggestions = useMemo(() => findUnitUnificationSuggestions(recipes), [recipes]);

  const unitRecipeCounts = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const r of recipes) {
      if (r.status === 'deleted') continue;
      const seenInRecipe = new Set<string>();
      for (const ing of r.ingredients) {
        const u = (ing.unit || splitIngredientParts(ing).unit || '').trim();
        if (!u) continue;
        const low = u.toLowerCase();
        if (!seenInRecipe.has(low)) {
          seenInRecipe.add(low);
          const existing = counts.get(low);
          if (existing) existing.count += 1;
          else counts.set(low, { label: u, count: 1 });
        }
      }
    }
    return counts;
  }, [recipes]);

  const extraRecipeUnits = useMemo(() => {
    const managedLow = new Set(units.map((u) => u.toLowerCase()));
    return Array.from(unitRecipeCounts.entries())
      .filter(([low]) => !managedLow.has(low))
      .map(([, val]) => val)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'));
  }, [unitRecipeCounts, units]);

  const ingredientCatalog = useMemo(() => {
    const map = new Map<string, { key: string; label: string; recipeIds: Set<string> }>();
    for (const r of recipes) {
      if (r.status === 'deleted') continue;
      for (const ing of r.ingredients) {
        const clean = ing.name.trim();
        if (!clean || isNonIngredientMetadata(clean)) continue;
        const baseName = splitIngredientParts(ing).name;
        const key = normalizeIngredientKey(baseName);
        if (!key || key.length < 2 || isNonIngredientMetadata(key)) continue;
        const existing = map.get(key);
        if (existing) {
          existing.recipeIds.add(r.id);
        } else {
          map.set(key, {
            key,
            label: buildIngredientSearchTerm(baseName) || baseName,
            recipeIds: new Set([r.id]),
          });
        }
      }
    }
    return Array.from(map.values())
      .map((item) => ({ key: item.key, label: item.label, count: item.recipeIds.size }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'));
  }, [recipes]);

  const filteredIngredients = useMemo(() => {
    const q = ingQuery.trim().toLowerCase();
    return ingredientCatalog.filter((item) => {
      const hasIcon = iconByIngKey.has(item.key);
      if (ingFilter === 'with_icon' && !hasIcon) return false;
      if (ingFilter === 'without_icon' && hasIcon) return false;
      if (q && !item.label.toLowerCase().includes(q) && !item.key.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ingredientCatalog, iconByIngKey, ingQuery, ingFilter]);

  const sourceGroups = useMemo(() => collectSourceGroups(recipes), [recipes]);

  const addUnit = () => {
    const clean = newUnit.trim();
    if (!clean) return;
    if (!units.some((u) => u.toLowerCase() === clean.toLowerCase())) {
      onUpdateUnits([...units, clean]);
    }
    setNewUnit('');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-[#DCE4DF] p-4 shadow-sm space-y-3">
        <h2 className="text-lg font-bold text-[#1A241E]">Einstellungen & Stammdaten</h2>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'units', label: `Einheiten (${units.length})` },
            { id: 'ingredients', label: `Zutaten & Bilder (${ingredientCatalog.length})` },
            { id: 'sources', label: `Quellen (${sourceGroups.length})` },
            { id: 'other', label: 'Cloud & App' },
          ].map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setSection(tabItem.id as typeof section)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors min-h-0 ${
                section === tabItem.id
                  ? 'bg-[#1F4235] text-white border-[#1F4235]'
                  : 'bg-[#F7F8F6] text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Einheiten verwalten */}
      {section === 'units' && (
        <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-base">Einheiten für Dropdowns</h3>
              <p className="text-xs text-gray-500">
                Diese Einheiten stehen im Rezept-Editor zur Auswahl (auch weiterhin frei eintippbar).
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateUnits([...DEFAULT_UNITS])}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 min-h-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Standard wiederherstellen
            </button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addUnit()}
              placeholder="Neue Einheit (z. B. Msp., Schale, Kugel)…"
              className="flex-1 px-3.5 py-2 rounded-xl border border-gray-300 text-sm"
            />
            <button
              type="button"
              onClick={addUnit}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F4235] text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Hinzufügen
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {units.map((unit) => {
              const count = unitRecipeCounts.get(unit.toLowerCase())?.count ?? 0;
              return (
                <span
                  key={unit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-sm font-medium border border-[#DCE4DF]"
                >
                  <span>{unit}</span>
                  <span className="text-xs text-[#2F5D50]/80 tabular-nums">({count})</span>
                  <button
                    type="button"
                    onClick={() => onUpdateUnits(units.filter((u) => u !== unit))}
                    className="text-gray-500 hover:text-red-700 min-h-0 p-0.5"
                    title={`${unit} entfernen`}
                    aria-label={`${unit} entfernen`}
                  >
                    ✕
                  </button>
                </span>
              );
            })}
          </div>

          {extraRecipeUnits.length > 0 && (
            <div className="pt-3 border-t border-gray-100 space-y-2">
              <p className="text-xs font-semibold text-gray-600">
                Weitere in Rezepten gefundene Einheiten (antippen zum Übernehmen):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {extraRecipeUnits.slice(0, 30).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onUpdateUnits([...units, item.label])}
                    className="px-2.5 py-1 rounded-lg bg-white border border-gray-300 text-xs text-gray-700 hover:bg-[#EEF3F0] min-h-0"
                  >
                    + {item.label} ({item.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-gray-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#1A241E]">
                  Zutaten ins 5-teilige Schema zerlegen &amp; vereinheitlichen
                </h4>
                <p className="text-xs text-gray-500">
                  Extrahiert Menge, Einheit, Zutat und Zusatz aus älteren Rezepttexten und vereinheitlicht Schreibvarianten in einem Schritt.
                </p>
              </div>
              <button
                type="button"
                disabled={migrating || recipes.length === 0}
                onClick={async () => {
                  setMigrating(true);
                  setUnifyMsg(null);
                  try {
                    const summary = migrateIngredientsToSchema(recipes);
                    const updatedMap = new Map(summary.updatedRecipes.map((r) => [r.id, r]));
                    const afterSplit = recipes.map((r) => updatedMap.get(r.id) ?? r);
                    const suggestions = findUnitUnificationSuggestions(afterSplit);
                    const unified = suggestions.length > 0 ? applyUnitReplacements(afterSplit, suggestions) : [];
                    for (const u of unified) updatedMap.set(u.id, u);
                    const allUpdated = Array.from(updatedMap.values());
                    if (allUpdated.length > 0) {
                      await onMigrateIngredients(allUpdated);
                    }
                    setMigrationReport({ ...summary, updatedRecipes: allUpdated });
                    if (unified.length > 0) {
                      setUnifyMsg(`${unified.length} Rezepte mit ${suggestions.length} Einheiten-Varianten vereinheitlicht.`);
                    }
                  } finally {
                    setMigrating(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-bold disabled:opacity-50"
              >
                {migrating ? 'Zerlege & vereinheitliche…' : 'Jetzt zerlegen & vereinheitlichen'}
              </button>
            </div>

            {migrationReport && (
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#DCE4DF] space-y-2 text-xs">
                <div className="font-semibold text-[#1F4235]">
                  Ergebnis: {migrationReport.changedIngredients} Zutaten in {migrationReport.updatedRecipes.length}{' '}
                  Rezepten zerlegt &amp; gespeichert • {migrationReport.alreadyCleanCount} bereits sauber •{' '}
                  {migrationReport.unparsedItems.length} ohne Menge/Einheit (von {migrationReport.totalIngredients} gesamt).
                </div>
                {migrationReport.unparsedItems.length > 0 && (
                  <details className="pt-1">
                    <summary className="cursor-pointer font-semibold text-gray-700">
                      Zutaten ohne Mengenangabe / Sonderzeilen anzeigen ({migrationReport.unparsedItems.length})
                    </summary>
                    <ul className="mt-2 max-h-56 overflow-y-auto divide-y divide-gray-200 bg-white rounded-lg border border-gray-200 px-2.5">
                      {migrationReport.unparsedItems.slice(0, 150).map((item, idx) => (
                        <li key={idx} className="py-1.5 flex flex-wrap justify-between gap-2">
                          <span className="font-medium text-gray-800">{item.rawText}</span>
                          <span className="text-gray-500">
                            {item.recipeTitle} ({item.reason})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>

          {/* Einheiten vereinheitlichen */}
          <div className="pt-3 border-t border-gray-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#1A241E]">
                  Einheiten vereinheitlichen ({unitSuggestions.length} Vorschläge)
                </h4>
                <p className="text-xs text-gray-500">
                  Fasst Schreibvarianten (z. B. „geh TL“, „gehäufter TL“ → „TL“ + Zusatz „gehäuft“) in allen betroffenen Rezepten zusammen.
                </p>
              </div>
              {unitSuggestions.length > 0 && (
                <button
                  type="button"
                  disabled={migrating}
                  onClick={async () => {
                    setMigrating(true);
                    setUnifyMsg(null);
                    try {
                      const updated = applyUnitReplacements(recipes, unitSuggestions);
                      if (updated.length > 0) {
                        await onMigrateIngredients(updated);
                      }
                      setUnifyMsg(`${updated.length} Rezepte mit ${unitSuggestions.length} Ersetzungen vereinheitlicht.`);
                    } finally {
                      setMigrating(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-bold disabled:opacity-50 min-h-0"
                >
                  Alle {unitSuggestions.length} Vorschläge anwenden
                </button>
              )}
            </div>

            {unifyMsg && (
              <p className="text-xs font-medium text-[#1F4235] bg-[#EEF3F0] border border-[#DCE4DF] px-3 py-2 rounded-xl">
                {unifyMsg}
              </p>
            )}

            {unitSuggestions.length > 0 ? (
              <ul className="divide-y divide-gray-100 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-[#F7F8F6] px-3">
                {unitSuggestions.map((sug) => (
                  <li
                    key={`${sug.fromUnit}-${sug.toUnit}-${sug.extraNote ?? ''}`}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-white border border-gray-300 font-mono text-xs">
                        {sug.fromUnit}
                      </span>
                      <span className="text-gray-400">→</span>
                      <span className="px-2 py-0.5 rounded bg-[#EEF3F0] border border-[#C8D7CE] font-semibold text-[#1F4235] text-xs">
                        {sug.toUnit}
                      </span>
                      {sug.extraNote && (
                        <span className="text-xs text-gray-600">+ Zusatz „{sug.extraNote}“</span>
                      )}
                      <span className="text-xs text-gray-500 ml-1">
                        ({sug.affectedRecipes} {sug.affectedRecipes === 1 ? 'Rezept' : 'Rezepte'})
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={migrating}
                      onClick={async () => {
                        setMigrating(true);
                        setUnifyMsg(null);
                        try {
                          const updated = applyUnitReplacements(recipes, [sug]);
                          if (updated.length > 0) {
                            await onMigrateIngredients(updated);
                          }
                          setUnifyMsg(
                            `„${sug.fromUnit}“ → „${sug.toUnit}“ in ${updated.length} ${
                              updated.length === 1 ? 'Rezept' : 'Rezepten'
                            } ersetzt.`
                          );
                        } finally {
                          setMigrating(false);
                        }
                      }}
                      className="px-3 py-1 rounded-lg bg-white border border-gray-300 text-xs font-semibold text-[#1F4235] hover:bg-[#EEF3F0] min-h-0"
                    >
                      Ersetzen
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-gray-500">Alle erkannten Schreibvarianten sind bereits vereinheitlicht.</p>
            )}

            {/* Manuelle Einheit-Ersetzung */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                value={manualFromUnit}
                onChange={(e) => setManualFromUnit(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white min-h-0"
                aria-label="Alte Einheit wählen"
              >
                <option value="">Einheit wählen…</option>
                {Array.from(unitRecipeCounts.values())
                  .sort((a, b) => b.count - a.count)
                  .map((u) => (
                    <option key={u.label} value={u.label}>
                      {u.label} ({u.count} Rezepte)
                    </option>
                  ))}
              </select>
              <span className="text-xs text-gray-400">→</span>
              <input
                type="text"
                value={manualToUnit}
                onChange={(e) => setManualToUnit(e.target.value)}
                placeholder="Neue Einheit (z. B. EL)"
                className="w-40 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white min-h-0"
              />
              <button
                type="button"
                disabled={migrating || !manualFromUnit || !manualToUnit.trim()}
                onClick={async () => {
                  setMigrating(true);
                  setUnifyMsg(null);
                  try {
                    const updated = applyUnitReplacements(recipes, [
                      { fromUnit: manualFromUnit, toUnit: manualToUnit.trim() },
                    ]);
                    if (updated.length > 0) {
                      await onMigrateIngredients(updated);
                    }
                    setUnifyMsg(
                      `„${manualFromUnit}“ → „${manualToUnit.trim()}“ in ${updated.length} ${
                        updated.length === 1 ? 'Rezept' : 'Rezepten'
                      } ersetzt.`
                    );
                    setManualFromUnit('');
                    setManualToUnit('');
                  } finally {
                    setMigrating(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[#EEF3F0] border border-[#C8D7CE] text-[#1F4235] text-xs font-semibold disabled:opacity-50 min-h-0"
              >
                Manuell ersetzen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Zutatenliste mit Bildchen */}
      {section === 'ingredients' && (
        <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-base">Zutaten & Bildchen</h3>
              <p className="text-xs text-gray-500">
                {iconByIngKey.size} von {ingredientCatalog.length} Zutaten haben aktuell ein Bildchen.
              </p>
            </div>
            <div className="flex gap-1.5">
              {[
                { id: 'all', label: 'Alle' },
                { id: 'with_icon', label: 'Mit Bild' },
                { id: 'without_icon', label: 'Ohne Bild' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setIngFilter(f.id as typeof ingFilter)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border min-h-0 ${
                    ingFilter === f.id
                      ? 'bg-[#2F5D50] text-white border-[#2F5D50]'
                      : 'bg-white text-gray-600 border-gray-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
            <input
              type="search"
              value={ingQuery}
              onChange={(e) => setIngQuery(e.target.value)}
              placeholder="Zutat suchen…"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm"
            />
          </div>

          {ingRenameMsg && (
            <p className="text-xs font-medium text-[#1F4235] bg-[#EEF3F0] border border-[#DCE4DF] px-3 py-2 rounded-xl">
              {ingRenameMsg}
            </p>
          )}

          <div className="divide-y divide-gray-100 max-h-[60vh] overflow-y-auto">
            {filteredIngredients.slice(0, 150).map((item) => {
              const iconUrl = iconByIngKey.get(item.key);
              const isZoomed = zoomedIngKey === item.key;
              const calLookup = lookupCalorieEntry(item.label, calorieOverrides);
              return (
                <div
                  key={item.key}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSearchIngredientIcon(item.label);
                  }}
                  onTouchStart={() => {
                    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                    longPressTimerRef.current = setTimeout(() => {
                      onSearchIngredientIcon(item.label);
                    }, 550);
                  }}
                  onTouchEnd={() => {
                    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                  }}
                  onTouchMove={() => {
                    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                  }}
                  title="Klick aufs Bild vergrößert • Rechtsklick / lange antippen: neu definieren"
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {iconUrl ? (
                      <button
                        type="button"
                        onClick={() => setZoomedIngKey((prev) => (prev === item.key ? null : item.key))}
                        className="relative shrink-0 min-h-0 p-0 rounded-full focus:outline-none"
                        title="Bild vergrößern (Rechtsklick: neu definieren)"
                      >
                        <img
                          src={iconUrl}
                          alt={item.label}
                          className={`w-10 h-10 rounded-full object-cover border border-[#DCE4DF] transition hover:ring-2 hover:ring-[#2F5D50] ${
                            isZoomed ? 'ring-2 ring-[#1F4235]' : ''
                          }`}
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => isOnline && onSearchIngredientIcon(item.label)}
                        className="w-10 h-10 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-xs text-gray-400 shrink-0 hover:bg-[#EEF3F0] min-h-0"
                        title="Bildchen suchen"
                      >
                        —
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      {renamingIngKey === item.key ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={renamingIngName}
                            onChange={(e) => setRenamingIngName(e.target.value)}
                            onKeyDown={async (e) => {
                              if (e.key === 'Enter' && renamingIngName.trim()) {
                                const { updatedRecipes, renamedCount } = renameIngredientInRecipes(
                                  recipes,
                                  item.key,
                                  renamingIngName
                                );
                                if (updatedRecipes.length > 0) {
                                  await onMigrateIngredients(updatedRecipes);
                                }
                                setIngRenameMsg(
                                  `„${item.label}“ → „${renamingIngName.trim()}“ in ${updatedRecipes.length} Rezepten (${renamedCount}×) umbenannt.`
                                );
                                setRenamingIngKey(null);
                              } else if (e.key === 'Escape') {
                                setRenamingIngKey(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-gray-300 text-sm w-44 min-h-0"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={migrating || !renamingIngName.trim()}
                            onClick={async () => {
                              setMigrating(true);
                              try {
                                const { updatedRecipes, renamedCount } = renameIngredientInRecipes(
                                  recipes,
                                  item.key,
                                  renamingIngName
                                );
                                if (updatedRecipes.length > 0) {
                                  await onMigrateIngredients(updatedRecipes);
                                }
                                setIngRenameMsg(
                                  `„${item.label}“ → „${renamingIngName.trim()}“ in ${updatedRecipes.length} Rezepten (${renamedCount}×) umbenannt.`
                                );
                                setRenamingIngKey(null);
                              } finally {
                                setMigrating(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#1F4235] text-white text-xs font-semibold min-h-0"
                          >
                            Speichern
                          </button>
                          <button
                            type="button"
                            disabled={migrating}
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  `Zutat „${item.label}“ wirklich aus allen ${item.count} Rezepten (und ihr Bildchen) löschen?`
                                )
                              ) {
                                return;
                              }
                              setMigrating(true);
                              try {
                                const { updatedRecipes, removedCount } = deleteIngredientFromRecipes(
                                  recipes,
                                  item.key
                                );
                                if (updatedRecipes.length > 0) {
                                  await onMigrateIngredients(updatedRecipes);
                                }
                                if (iconUrl) {
                                  await onDeleteIngredientIcon(item.key);
                                }
                                setIngRenameMsg(
                                  `„${item.label}“ aus ${updatedRecipes.length} Rezepten (${removedCount}×) entfernt.`
                                );
                                setRenamingIngKey(null);
                              } finally {
                                setMigrating(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-100 min-h-0"
                            title={`Aus allen ${item.count} Rezepten löschen`}
                          >
                            Aus {item.count} Rezepten löschen
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingIngKey(null)}
                            className="px-2 py-1 rounded-lg border border-gray-300 text-xs min-h-0"
                          >
                            Abbrechen
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="text-sm font-semibold text-[#1A241E] truncate">{item.label}</div>
                          <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-2">
                            <span>
                              Schlüssel: {item.key} • in {item.count} Rezept{item.count === 1 ? '' : 'en'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cur = calLookup.entry;
                                const rawKcal = window.prompt(
                                  `Kalorien pro 100 g/ml für „${item.label}“:`,
                                  cur ? String(cur.kcalPer100) : ''
                                );
                                if (rawKcal === null) return;
                                const kcalVal = Number.parseFloat(rawKcal.replace(',', '.'));
                                if (!Number.isFinite(kcalVal) || kcalVal < 0) return;
                                const rawPiece = window.prompt(
                                  `Optional: Gewicht pro Stück/Zehe/Scheibe in g für „${item.label}“ (leer lassen wenn nicht nötig):`,
                                  cur?.gramsPerPiece ? String(cur.gramsPerPiece) : ''
                                );
                                const pieceVal =
                                  rawPiece && rawPiece.trim()
                                    ? Number.parseFloat(rawPiece.replace(',', '.'))
                                    : undefined;
                                void onUpdateCalorieOverride(item.key, {
                                  kcalPer100: Math.round(kcalVal),
                                  ...(pieceVal && Number.isFinite(pieceVal) && pieceVal > 0
                                    ? { gramsPerPiece: Math.round(pieceVal * 10) / 10 }
                                    : {}),
                                });
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[11px] font-medium min-h-0 ${
                                calLookup.entry
                                  ? 'bg-[#EEF3F0] border-[#DCE4DF] text-[#1F4235] hover:bg-[#E1EBE5]'
                                  : 'bg-gray-50 border-dashed border-gray-300 text-gray-500 hover:text-[#1F4235]'
                              }`}
                              title="Kalorienwert bearbeiten"
                            >
                              {calLookup.entry
                                ? `${calLookup.entry.kcalPer100} kcal/100g${
                                    calLookup.entry.gramsPerPiece ? ` · ${calLookup.entry.gramsPerPiece}g/Stk` : ''
                                  }`
                                : '+ kcal'}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingIngKey(item.key);
                        setRenamingIngName(item.label);
                      }}
                      className="p-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-[#EEF3F0] hover:text-[#1F4235] min-h-0"
                      title={`„${item.label}“ in allen ${item.count} Rezepten umbenennen`}
                      aria-label="Zutat umbenennen"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onShowIngredientRecipes(item.key, item.label)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 text-xs font-semibold hover:bg-[#EEF3F0] hover:text-[#1F4235] min-h-0"
                      title={`Alle ${item.count} Rezepte mit „${item.label}“ anzeigen`}
                    >
                      <BookOpen className="w-3.5 h-3.5" /> {item.count}
                    </button>
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => onSearchIngredientIcon(item.label)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EEF3F0] text-[#1F4235] text-xs font-semibold hover:bg-[#E1EBE5] disabled:opacity-50 min-h-0"
                      title="Passendes Bildchen im Netz suchen"
                    >
                      <Globe className="w-3.5 h-3.5" /> Bild
                    </button>
                    {iconUrl && (
                      <button
                        type="button"
                        onClick={() => onDeleteIngredientIcon(item.key)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 min-h-0"
                        title="Bildchen löschen"
                        aria-label="Bildchen löschen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredIngredients.length > 150 && (
              <p className="py-2 text-xs text-center text-gray-500">
                Zeige erste 150 von {filteredIngredients.length} Treffern – bitte oben weiter eingrenzen.
              </p>
            )}
          </div>

          {zoomedIngKey && iconByIngKey.get(zoomedIngKey) && (() => {
            const zoomedItem = ingredientCatalog.find((i) => i.key === zoomedIngKey);
            return (
              <div
                className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                onClick={() => setZoomedIngKey(null)}
              >
                <div
                  className="bg-white rounded-2xl p-4 shadow-2xl border border-[#DCE4DF] flex flex-col items-center gap-3 max-w-xs w-full"
                  onClick={(e) => e.stopPropagation()}
                >
                  <img
                    src={iconByIngKey.get(zoomedIngKey)!}
                    alt={zoomedItem?.label || zoomedIngKey}
                    className="w-48 h-48 rounded-2xl object-cover border border-gray-200 bg-[#EEF3F0]"
                  />
                  <div className="text-center">
                    <div className="font-bold text-base text-[#1A241E]">{zoomedItem?.label || zoomedIngKey}</div>
                    <div className="text-xs text-gray-500">Schlüssel: {zoomedIngKey}</div>
                  </div>
                  <div className="flex gap-2 w-full">
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => {
                        const lbl = zoomedItem?.label || zoomedIngKey;
                        setZoomedIngKey(null);
                        onSearchIngredientIcon(lbl);
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-xs font-semibold disabled:opacity-50"
                    >
                      <Globe className="w-3.5 h-3.5" /> Neu definieren
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomedIngKey(null)}
                      className="px-4 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-semibold"
                    >
                      Schließen
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 3. Quellen verwalten */}
      {section === 'sources' && (
        <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
          <div>
            <h3 className="font-bold text-base">Quellen-Gruppen</h3>
            <p className="text-xs text-gray-500">
              Hier kannst du die Anzeigenamen deiner Quellen-Gruppen für den Suchfilter anpassen.
            </p>
          </div>
          <div className="divide-y divide-gray-100">
            {sourceGroups.map((grp) => {
              const isEditing = editingSourceId === grp.id;
              return (
                <div key={grp.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  {isEditing ? (
                    <div className="flex flex-1 gap-2">
                      <input
                        type="text"
                        value={editingSourceName}
                        onChange={(e) => setEditingSourceName(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-gray-300 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomSourceLabel(grp.id, editingSourceName);
                          setEditingSourceId(null);
                          onSourcesChanged();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#1F4235] text-white text-xs font-semibold min-h-0"
                      >
                        Speichern
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSourceId(null)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs min-h-0"
                      >
                        Abbrechen
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="text-sm font-semibold text-[#1A241E]">{grp.label}</div>
                        <div className="text-xs text-gray-500">{grp.count} Rezepte</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSourceId(grp.id);
                            setEditingSourceName(grp.label);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 min-h-0"
                        >
                          Umbenennen
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomSourceLabel(grp.id, '');
                            onSourcesChanged();
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-xs text-gray-500 hover:bg-gray-100 min-h-0"
                          title="Standardnamen wiederherstellen"
                        >
                          Reset
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Ähnliches (Cloud & App) */}
      {section === 'other' && (
        <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
          <h3 className="font-bold text-base">Cloud-Verbindung & App</h3>
          <div className="space-y-2 text-sm text-gray-700">
            <div>
              Status:{' '}
              <strong>{cloudStatus.cloudEnabled ? 'Verbunden' : 'Lokal (keine Cloud konfiguriert)'}</strong>
            </div>
            {cloudStatus.cloudEnabled && (
              <div>
                Online-Bestand: <strong>{cloudStatus.recipeCount ?? 0}</strong> Rezepte,{' '}
                <strong>{cloudStatus.photoCount ?? 0}</strong> Fotos,{' '}
                <strong>{cloudStatus.iconCount ?? 0}</strong> Zutaten-Bildchen
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-gray-100">
            <label className="block text-xs font-semibold text-gray-600">Gespeicherte Haushalts-PIN</label>
            <div className="flex gap-2">
              <input
                type="password"
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value)}
                placeholder="Haushalts-PIN…"
                className="flex-1 px-3.5 py-2 rounded-xl border border-gray-300 text-sm"
              />
              <button
                type="button"
                onClick={async () => {
                  setSavedHouseholdPin(pinDraft);
                  setPinSavedMsg('PIN gespeichert & synchronisiert.');
                  await onSyncCloud();
                }}
                className="px-4 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-semibold"
              >
                Speichern & Sync
              </button>
            </div>
            {pinSavedMsg && <p className="text-xs text-[#2F5D50] font-medium">{pinSavedMsg}</p>}
          </div>

          <div className="space-y-2 pt-3 border-t border-gray-100">
            <div className="text-xs font-semibold text-gray-600">App-Version &amp; Browser-Cache</div>
            <p className="text-xs text-gray-500">
              Falls auf iPad/iPhone noch eine ältere Version angezeigt wird, kannst du hier den Service-Worker-Cache leeren und die neueste Version sofort laden (deine Rezepte bleiben erhalten).
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map((r) => r.unregister()));
                  }
                  if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(keys.map((k) => caches.delete(k)));
                  }
                } finally {
                  window.location.href = `${window.location.pathname}?v=${Date.now()}`;
                }
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EEF3F0] border border-[#C8D7CE] text-[#1F4235] text-xs font-bold hover:bg-[#E1EBE5]"
            >
              <RotateCcw className="w-3.5 h-3.5" /> App-Update erzwingen (Cache leeren)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
