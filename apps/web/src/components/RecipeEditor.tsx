import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Save, Trash2, X } from 'lucide-react';
import { splitIngredientParts } from '../utils/ingredientHelper';
import {
  MAIN_CATEGORIES,
  SUB_CATEGORIES,
  computeContentHash,
  slugify,
  type Ingredient,
  type Recipe,
  type RecipeStatus,
  type Step,
} from '@rezepte/shared';

const DEFAULT_UNITS = [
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

interface ComboInputProps {
  value: string;
  onChange: (val: string) => void;
  options: string[];
  placeholder?: string;
  className?: string;
  maxItems?: number;
}

function ComboInput({ value, onChange, options, placeholder, className = '', maxItems = 30 }: ComboInputProps) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const filtered = useMemo(() => {
    const q = showAll ? '' : value.trim().toLowerCase();
    if (!q) return options.slice(0, maxItems);
    const prefix: string[] = [];
    const sub: string[] = [];
    for (const opt of options) {
      const low = opt.toLowerCase();
      if (low.startsWith(q)) prefix.push(opt);
      else if (low.includes(q)) sub.push(opt);
      if (prefix.length + sub.length >= maxItems * 2) break;
    }
    return [...prefix, ...sub].slice(0, maxItems);
  }, [options, value, showAll, maxItems]);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onFocus={() => {
            setShowAll(false);
            setOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setShowAll(false);
            setOpen(true);
            setActiveIdx(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && open && activeIdx >= 0 && filtered[activeIdx]) {
              e.preventDefault();
              onChange(filtered[activeIdx]);
              setOpen(false);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className="w-full pl-2.5 pr-7 py-2 rounded-lg border border-gray-300 text-sm bg-white min-h-0"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setShowAll((s) => !open || !s);
            setOpen((v) => !v);
          }}
          aria-label="Auswahl öffnen"
          className="absolute right-1 p-1 text-gray-400 hover:text-gray-700 min-h-0"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>
      {open && filtered.length > 0 && (
        <ul className="absolute left-0 right-0 mt-1 max-h-52 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg z-40 py-1 text-sm">
          {filtered.map((opt, idx) => (
            <li key={opt}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(opt);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 hover:bg-[#EEF3F0] min-h-0 ${
                  idx === activeIdx ? 'bg-[#EEF3F0] font-semibold text-[#1F4235]' : 'text-gray-800'
                }`}
              >
                {opt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface RecipeEditorProps {
  recipe?: Recipe;
  knownUnits?: string[];
  knownIngredients?: string[];
  onSave: (updated: Recipe) => Promise<void>;
  onCancel: () => void;
}

export function RecipeEditor({
  recipe,
  knownUnits = [],
  knownIngredients = [],
  onSave,
  onCancel,
}: RecipeEditorProps) {
  const unitOptions = useMemo(() => {
    const base = knownUnits.length > 0 ? knownUnits : DEFAULT_UNITS;
    const seen = new Set<string>();
    const list: string[] = [];
    for (const u of base) {
      const clean = u.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    }
    return list;
  }, [knownUnits]);
  const isNew = !recipe;
  const recipeId = recipe?.id ?? crypto.randomUUID();

  const initialSub = SUB_CATEGORIES.find((s) => s.id === recipe?.categoryId) ?? SUB_CATEGORIES[0];
  const [title, setTitle] = useState(recipe?.title ?? '');
  const [mainCategoryId, setMainCategoryId] = useState(initialSub.parentId ?? MAIN_CATEGORIES[0].id);
  const [categoryId, setCategoryId] = useState(initialSub.id);
  const [status, setStatus] = useState<RecipeStatus>(recipe?.status ?? 'published');
  const [servings, setServings] = useState(recipe?.servings ? String(recipe.servings) : '');
  const [yieldText, setYieldText] = useState(recipe?.yieldText ?? '');
  const [notes, setNotes] = useState(recipe?.notes ?? '');
  const [ingredients, setIngredients] = useState<Ingredient[]>(
    recipe?.ingredients.length
      ? recipe.ingredients.map((item) => {
          if (item.note || item.unit) return item;
          const parts = splitIngredientParts(item);
          return {
            ...item,
            unit: parts.unit || item.unit,
            name: parts.name || item.name,
            note: parts.note || item.note,
          };
        })
      : [{ id: crypto.randomUUID(), recipeId, position: 0, name: '', optional: false }]
  );
  const [steps, setSteps] = useState<Step[]>(
    recipe?.steps.length
      ? recipe.steps
      : [{ id: crypto.randomUUID(), recipeId, position: 0, text: '', equipment: [] }]
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const moveItem = <T,>(list: T[], idx: number, dir: -1 | 1): T[] => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return list;
    const copy = [...list];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    return copy;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Bitte gib einen Rezeptnamen ein, damit du das Rezept wiederfindest.');
      return;
    }

    const cleanIngredients = ingredients
      .filter((i) => i.name.trim().length > 0)
      .map((i, idx) => ({
        ...i,
        position: idx,
        displayQuantity:
          i.quantity !== undefined || i.unit
            ? `${i.quantity ?? ''}${i.unit ? ` ${i.unit}` : ''}`.trim()
            : i.displayQuantity,
      }));

    const cleanSteps = steps
      .filter((s) => s.text.trim().length > 0)
      .map((s, idx) => ({ ...s, position: idx }));

    const effectiveStatus: RecipeStatus =
      status === 'published' && (cleanIngredients.length === 0 || cleanSteps.length === 0)
        ? 'draft'
        : status;

    const now = new Date().toISOString();
    const origIng =
      recipe?.originalIngredients ??
      cleanIngredients.map((i) => [i.displayQuantity, i.name].filter(Boolean).join(' ')).join('\n');
    const origSteps = recipe?.originalInstructions ?? cleanSteps.map((s) => s.text).join('\n');

    const saved: Recipe = {
      ...(recipe ?? {
        id: recipeId,
        slug: slugify(cleanTitle),
        diets: [],
        allergens: [],
        equipment: [],
        ratingCount: 0,
        cookedCount: 0,
        language: 'de',
        legacyFlags: [],
        similarToIds: [],
        duplicateCandidateIds: [],
        tags: [],
        createdAt: now,
      }),
      title: cleanTitle,
      categoryId,
      status: effectiveStatus,
      servings: servings ? Number(servings.replace(',', '.')) || undefined : undefined,
      yieldText: yieldText.trim() || undefined,
      notes: notes.trim() || undefined,
      ingredients: cleanIngredients,
      steps: cleanSteps,
      originalIngredients: origIng,
      originalInstructions: origSteps,
      contentHash: computeContentHash(
        `${cleanTitle}|${categoryId}|${cleanIngredients.map((i) => i.name).join(',')}|${cleanSteps
          .map((s) => s.text)
          .join(',')}`
      ),
      version: (recipe?.version ?? 0) + 1,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSave(saved);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-6 shadow-sm">
      <div className="flex items-center justify-between border-b border-gray-100 pb-3">
        <h2 className="text-lg font-bold text-[#1A241E]">
          {isNew ? 'Neues Rezept anlegen' : `Rezept bearbeiten: ${recipe.title}`}
        </h2>
        <button type="button" onClick={onCancel} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Abbrechen">
          <X className="w-5 h-5" />
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      {/* Grunddaten */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Rezeptname *</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="z. B. Topfenstrudel"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
          />
        </div>

        <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Hauptgruppe *</label>
            <select
              value={mainCategoryId}
              onChange={(e) => {
                const nextMain = e.target.value;
                setMainCategoryId(nextMain);
                const firstSub = SUB_CATEGORIES.find((s) => s.parentId === nextMain);
                if (firstSub) setCategoryId(firstSub.id);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
            >
              {MAIN_CATEGORIES.map((main) => (
                <option key={main.id} value={main.id}>
                  {main.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Unterkategorie *</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
            >
              {SUB_CATEGORIES.filter((s) => s.parentId === mainCategoryId).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as RecipeStatus)}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
          >
            <option value="published">Freigegeben</option>
            <option value="draft">Entwurf (unvollständig)</option>
            <option value="archived">Archiviert</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Basisportionen</label>
          <input
            type="number"
            step="0.5"
            min="1"
            max="100"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            placeholder="z. B. 4"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Ausbeute (optional)</label>
          <input
            type="text"
            value={yieldText}
            onChange={(e) => setYieldText(e.target.value)}
            placeholder="z. B. 1 Blech, ca. 12 Stück"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
          />
        </div>
      </div>

      {/* Zutaten */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base">Zutaten</h3>
          <button
            type="button"
            onClick={() =>
              setIngredients([
                ...ingredients,
                { id: crypto.randomUUID(), recipeId, position: ingredients.length, name: '', optional: false },
              ])
            }
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-xs font-semibold min-h-0"
          >
            <Plus className="w-4 h-4" /> Zutat
          </button>
        </div>
        <div className="space-y-2">
          {ingredients.map((ing, idx) => (
            <div key={ing.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-[#F7F8F6] p-2 rounded-xl">
              <input
                type="text"
                value={ing.quantity ?? ing.displayQuantity ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  const num = Number(val.replace(',', '.'));
                  setIngredients(
                    ingredients.map((item) =>
                      item.id === ing.id
                        ? {
                            ...item,
                            quantity: Number.isFinite(num) && val.trim() !== '' ? num : undefined,
                            displayQuantity: val,
                          }
                        : item
                    )
                  );
                }}
                placeholder="Menge"
                className="w-20 px-2.5 py-2 rounded-lg border border-gray-300 text-sm bg-white min-h-0"
              />
              <ComboInput
                value={ing.unit ?? ''}
                onChange={(val) =>
                  setIngredients(
                    ingredients.map((item) => (item.id === ing.id ? { ...item, unit: val || undefined } : item))
                  )
                }
                options={unitOptions}
                placeholder="Einheit"
                className="w-24 shrink-0"
                maxItems={25}
              />
              <ComboInput
                value={ing.name}
                onChange={(val) =>
                  setIngredients(
                    ingredients.map((item) => (item.id === ing.id ? { ...item, name: val } : item))
                  )
                }
                options={knownIngredients}
                placeholder="Zutat (tippen…)"
                className="w-36 sm:w-44 shrink-0"
                maxItems={25}
              />
              <input
                type="text"
                value={ing.note ?? ''}
                onChange={(e) =>
                  setIngredients(
                    ingredients.map((item) => (item.id === ing.id ? { ...item, note: e.target.value || undefined } : item))
                  )
                }
                placeholder="Zusatz (z. B. gehackt, klein…)"
                className="flex-1 min-w-[140px] px-2.5 py-2 rounded-lg border border-gray-300 text-sm bg-white min-h-0"
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setIngredients(moveItem(ingredients, idx, -1))}
                  className="p-1.5 rounded-lg hover:bg-gray-200 min-h-0"
                  aria-label="Nach oben"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIngredients(moveItem(ingredients, idx, 1))}
                  className="p-1.5 rounded-lg hover:bg-gray-200 min-h-0"
                  aria-label="Nach unten"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIngredients(ingredients.filter((item) => item.id !== ing.id))}
                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 min-h-0"
                  aria-label="Zutat entfernen"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Zubereitungsschritte */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base">Zubereitungsschritte</h3>
          <button
            type="button"
            onClick={() =>
              setSteps([
                ...steps,
                { id: crypto.randomUUID(), recipeId, position: steps.length, text: '', equipment: [] },
              ])
            }
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-xs font-semibold min-h-0"
          >
            <Plus className="w-4 h-4" /> Schritt
          </button>
        </div>
        <div className="space-y-2.5">
          {steps.map((step, idx) => (
            <div key={step.id} className="bg-[#F7F8F6] p-3 rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
                <span>Schritt {idx + 1}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSteps(moveItem(steps, idx, -1))}
                    className="p-1 rounded hover:bg-gray-200 min-h-0"
                    aria-label="Schritt nach oben"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSteps(moveItem(steps, idx, 1))}
                    className="p-1 rounded hover:bg-gray-200 min-h-0"
                    aria-label="Schritt nach unten"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSteps(steps.filter((s) => s.id !== step.id))}
                    className="p-1 rounded text-red-600 hover:bg-red-50 min-h-0"
                    aria-label="Schritt entfernen"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <textarea
                rows={3}
                value={step.text}
                onChange={(e) =>
                  setSteps(steps.map((s) => (s.id === step.id ? { ...s, text: e.target.value } : s)))
                }
                placeholder="Arbeitsschritt beschreiben..."
                className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Notizen */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Notizen / Tipps</label>
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="z. B. beim nächsten Mal weniger Zucker..."
          className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
        />
      </div>

      {/* Speichern / Abbrechen */}
      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={saving}
          className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1F4235] text-white font-bold text-sm"
        >
          <Save className="w-4 h-4" /> {saving ? 'Speichere…' : 'Änderungen speichern'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="py-3 px-4 rounded-xl border border-gray-300 text-gray-700 font-medium text-sm"
        >
          Abbrechen
        </button>
      </div>
    </form>
  );
}
