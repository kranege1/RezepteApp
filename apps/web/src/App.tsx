import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChefHat,
  ClipboardPaste,
  Cloud,
  Download,
  FileSpreadsheet,
  Globe,
  Lock,
  Minus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  Star,
  WifiOff,
  X,
} from 'lucide-react';
import { ALL_CATEGORIES, MAIN_CATEGORIES, type Recipe } from '@rezepte/shared';
import { offlineDb, type IngredientIcon, type LocalPhoto } from './db/offlineDb';
import { searchRecipes } from './utils/search';
import { collectSourceGroups, getRecipeSourceGroup } from './utils/sources';
import { optimizeImageFile, optimizeSquareIcon } from './utils/imageOptimizer';
import { fetchImageAsBlob, searchWebImagesForDish, type WebImageCandidate } from './utils/imageSearch';
import {
  buildIngredientSearchTerm,
  buildRecipeImageSearchQuery,
  isNonIngredientMetadata,
  normalizeIngredientKey,
  splitIngredientParts,
} from './utils/ingredientHelper';
import {
  calculateIngredientCalories,
  calculateRecipeCalories,
  lookupCalorieEntry,
  type CalorieEntry,
  type CalorieOverrideMap,
} from './utils/calorieHelper';
import {
  deleteIngredientIconFromCloud,
  fetchCloudStatus,
  pullAllFromCloud,
  pushIngredientIconToCloud,
  pushPhotoToCloud,
  pushRecipesBatchToCloud,
  pushRecipeToCloud,
  pushSettingToCloud,
  setSavedHouseholdPin,
  type CloudStatus,
} from './utils/cloudSync';
import { CookMode } from './components/CookMode';
import { CalorieLookupModal } from './components/CalorieLookupModal';
import { BatchImageImporter } from './components/BatchImageImporter';
import { BatchIngredientIconImporter } from './components/BatchIngredientIconImporter';
import { ImportWizard } from './components/ImportWizard';
import { RecipeEditor } from './components/RecipeEditor';
import { SettingsPanel, loadManagedUnits, saveManagedUnits } from './components/SettingsPanel';
import { TimerBar } from './components/TimerBar';
import { useBatchImageRunner } from './hooks/useBatchImageRunner';

type Tab = 'recipes' | 'import' | 'settings';

export function App() {
  const [tab, setTab] = useState<Tab>('recipes');
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [ingredientIcons, setIngredientIcons] = useState<IngredientIcon[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editingMode, setEditingMode] = useState<'edit' | 'new' | null>(null);
  const [cookModeOpen, setCookModeOpen] = useState(false);
  const [servings, setServings] = useState<number>(4);
  const [editingIngId, setEditingIngId] = useState<string | null>(null);
  const [editQtyInput, setEditQtyInput] = useState('');
  const [editUnitInput, setEditUnitInput] = useState('g');
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestInfo, setSuggestInfo] = useState<string | null>(null);
  const [photoPasteMsg, setPhotoPasteMsg] = useState<string | null>(null);
  const [managedUnits, setManagedUnits] = useState<string[]>(() => loadManagedUnits());
  const [calorieOverrides, setCalorieOverrides] = useState<CalorieOverrideMap>({});
  const [calorieModalTarget, setCalorieModalTarget] = useState<{ key: string; label: string } | null>(null);
  const [sourcesVersion, setSourcesVersion] = useState(0);
  const [zoomedIngKey, setZoomedIngKey] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [ingredientInput, setIngredientInput] = useState('');
  const [ingredientChips, setIngredientChips] = useState<string[]>([]);
  const [selectedIngKeyFilter, setSelectedIngKeyFilter] = useState<{ key: string; label: string } | null>(null);
  const [selectedMainCat, setSelectedMainCat] = useState<string>('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('rezepte_selected_sources');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [sourceDropdownOpen, setSourceDropdownOpen] = useState(false);
  const sourceDropdownRef = useRef<HTMLDivElement | null>(null);
  const [statusFilter, setStatusFilter] = useState<'published' | 'draft'>('published');
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>({ cloudEnabled: false, pinRequired: false, pinValid: true });
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [cloudUploadMsg, setCloudUploadMsg] = useState<string | null>(null);

  const [webImgOpen, setWebImgOpen] = useState(false);
  const [webImgTarget, setWebImgTarget] = useState<
    { kind: 'recipe'; recipeId: string } | { kind: 'ingredient'; key: string; label: string } | null
  >(null);
  const [webImgQuery, setWebImgQuery] = useState('');
  const [webImgResults, setWebImgResults] = useState<WebImageCandidate[]>([]);
  const [webImgLoading, setWebImgLoading] = useState(false);
  const [webImgSavingId, setWebImgSavingId] = useState<string | null>(null);
  const [webImgError, setWebImgError] = useState<string | null>(null);
  const [webImgProgress, setWebImgProgress] = useState<{ label: string; pct: number; seconds: number } | null>(null);
  const webImgAbortRef = useRef<AbortController | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadData = async () => {
    const [allRecipes, allPhotos, allIcons, calSetting] = await Promise.all([
      offlineDb.recipes.toArray(),
      offlineDb.photos.toArray(),
      offlineDb.ingredientIcons.toArray(),
      offlineDb.settings.get('ingredient_calories_v1'),
    ]);
    setRecipes(allRecipes);
    setPhotos(allPhotos);
    setIngredientIcons(allIcons);
    if (calSetting && typeof calSetting.value === 'object' && calSetting.value !== null) {
      setCalorieOverrides(calSetting.value as CalorieOverrideMap);
    }
  };

  const updateCalorieOverride = async (key: string, entry: CalorieEntry | null) => {
    const next: CalorieOverrideMap = { ...calorieOverrides };
    if (entry === null) {
      delete next[key];
    } else {
      next[key] = entry;
    }
    setCalorieOverrides(next);
    await offlineDb.settings.put({ key: 'ingredient_calories_v1', value: next });
    void pushSettingToCloud('ingredient_calories_v1', next);
  };

  const syncWithCloud = async () => {
    setSyncingCloud(true);
    try {
      const status = await fetchCloudStatus();
      setCloudStatus(status);
      if (status.cloudEnabled && status.pinValid) {
        await pullAllFromCloud((msg) => setCloudUploadMsg(msg));
        await loadData();
        const refreshed = await fetchCloudStatus();
        setCloudStatus(refreshed);
        setCloudUploadMsg(null);
      }
    } catch (err) {
      if (navigator.onLine) {
        setCloudUploadMsg(`Sync-Fehler: ${(err as Error).message}`);
      }
    } finally {
      setSyncingCloud(false);
    }
  };

  useEffect(() => {
    loadData().then(() => {
      syncWithCloud();
    });
    const onOnline = () => {
      setIsOnline(true);
      syncWithCloud();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const photoByRecipeId = useMemo(() => {
    const map = new Map<string, LocalPhoto>();
    for (const p of photos) {
      const existing = map.get(p.recipeId);
      if (!existing || p.createdAt >= existing.createdAt) {
        map.set(p.recipeId, p);
      }
    }
    return map;
  }, [photos]);

  const { batchState, startBatch, stopBatch } = useBatchImageRunner(() => {
    loadData();
    fetchCloudStatus().then(setCloudStatus).catch(() => {});
  });

  const iconByIngKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const ic of ingredientIcons) {
      map.set(ic.key, ic.dataUrl);
    }
    return map;
  }, [ingredientIcons]);

  const knownIngredients = useMemo(() => {
    const ingCounts = new Map<string, number>();
    for (const r of recipes) {
      for (const ing of r.ingredients) {
        const name = ing.name.trim();
        if (name && !isNonIngredientMetadata(name)) {
          const baseName = splitIngredientParts(ing).name;
          if (baseName) ingCounts.set(baseName, (ingCounts.get(baseName) ?? 0) + 1);
        }
      }
    }
    return Array.from(ingCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
      .map(([n]) => n);
  }, [recipes]);

  useEffect(() => {
    try {
      localStorage.setItem('rezepte_selected_sources', JSON.stringify(selectedSourceIds));
    } catch {
      // ignore storage quota errors
    }
  }, [selectedSourceIds]);

  useEffect(() => {
    if (!sourceDropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (sourceDropdownRef.current && !sourceDropdownRef.current.contains(e.target as Node)) {
        setSourceDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [sourceDropdownOpen]);

  const sourceGroups = useMemo(() => collectSourceGroups(recipes, statusFilter), [recipes, statusFilter, sourcesVersion]);

  const toggleSourceId = (id: string) => {
    setSelectedSourceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const hasActiveSearch =
    query.trim().length > 0 ||
    ingredientChips.length > 0 ||
    Boolean(selectedIngKeyFilter) ||
    Boolean(selectedMainCat) ||
    selectedSourceIds.length > 0 ||
    statusFilter !== 'published';

  // Wechsle die Vorschläge alle 15 Sekunden automatisch, solange keine Suchkriterien aktiv sind
  useEffect(() => {
    if (hasActiveSearch || tab !== 'recipes' || selectedRecipe || editingMode || webImgOpen) return;
    const id = setInterval(() => {
      setShuffleSeed((s) => s + 1);
    }, 15000);
    return () => clearInterval(id);
  }, [hasActiveSearch, tab, selectedRecipe, editingMode, webImgOpen]);

  const hits = useMemo(() => {
    const rawHits = searchRecipes(recipes, query, ingredientChips, {
      status: statusFilter,
    });
    const catFiltered = !selectedMainCat
      ? rawHits
      : rawHits.filter((h) => {
          const validSubIds = new Set(
            ALL_CATEGORIES.filter((c) => c.parentId === selectedMainCat).map((c) => c.id)
          );
          return validSubIds.has(h.recipe.categoryId);
        });

    const sourceFiltered =
      selectedSourceIds.length === 0
        ? catFiltered
        : catFiltered.filter((h) => selectedSourceIds.includes(getRecipeSourceGroup(h.recipe).id));

    const filtered = !selectedIngKeyFilter
      ? sourceFiltered
      : sourceFiltered.filter((h) =>
          h.recipe.ingredients.some(
            (ing) => normalizeIngredientKey(splitIngredientParts(ing).name) === selectedIngKeyFilter.key
          )
        );

    if (hasActiveSearch) return filtered;

    // Deterministisch-zufällige Mischung pro shuffleSeed für immer neue Koch-Ideen
    const copy = [...filtered];
    let seed = shuffleSeed;
    for (let i = copy.length - 1; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [recipes, query, ingredientChips, statusFilter, selectedMainCat, selectedSourceIds, selectedIngKeyFilter, hasActiveSearch, shuffleSeed]);

  const openRecipe = (r: Recipe) => {
    setSelectedRecipe(r);
    setServings(r.servings ?? 4);
    setEditingIngId(null);
    setSuggestInfo(null);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
    });
  };

  const fetchIngredientSuggestion = async (recipeTitle: string, ingredientName: string) => {
    setSuggestLoading(true);
    setSuggestInfo(null);
    try {
      const res = await fetch(
        `/api/ingredients/suggest?recipe=${encodeURIComponent(recipeTitle)}&ingredient=${encodeURIComponent(
          ingredientName
        )}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!res.ok) throw new Error('Web-Abfrage fehlgeschlagen');
      const data = (await res.json()) as {
        suggestion: { quantity: string; unit: string; line: string; source: string } | null;
        examples: Array<{ quantity: string; unit: string; line: string; source: string }>;
      };
      if (data.suggestion) {
        setEditQtyInput(data.suggestion.quantity);
        if (data.suggestion.unit) setEditUnitInput(data.suggestion.unit);
        setSuggestInfo(`Vorschlag laut ${data.suggestion.source}: „${data.suggestion.line}“`);
      } else {
        setSuggestInfo('Keine eindeutige Menge in Web-Rezepten gefunden.');
      }
    } catch {
      setSuggestInfo('Web-Vorschlag aktuell nicht erreichbar.');
    } finally {
      setSuggestLoading(false);
    }
  };

  const parseAndApplyPastedQuantity = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    // Match ranges like "2-4 EL", "1 bis 4 Esslöffeln", or single "30 g"
    const rangeMatch = clean.match(
      /(\d+(?:[.,]\d+)?)\s*(?:-|–|bis)\s*(\d+(?:[.,]\d+)?)\s*(dag|kg|ml|el|esslöffel(?:n)?|tl|teelöffel(?:n)?|stk|stück|prise(?:n)?|g|l)\b/i
    );
    const singleMatch = clean.match(
      /(\d+(?:[.,]\d+)?)\s*(dag|kg|ml|el|esslöffel(?:n)?|tl|teelöffel(?:n)?|stk|stück|prise(?:n)?|g|l)\b/i
    );
    const mapUnit = (u: string): string => {
      const low = u.toLowerCase();
      if (low.startsWith('esslöffel') || low === 'el') return 'EL';
      if (low.startsWith('teelöffel') || low === 'tl') return 'TL';
      if (low.startsWith('stück') || low === 'stk') return 'Stück';
      if (low.startsWith('prise')) return 'Prise';
      return low;
    };

    if (rangeMatch) {
      const a = Number(rangeMatch[1].replace(',', '.'));
      const b = Number(rangeMatch[2].replace(',', '.'));
      const avg = Math.round(((a + b) / 2) * 10) / 10;
      setEditQtyInput(String(avg));
      setEditUnitInput(mapUnit(rangeMatch[3]));
      setSuggestInfo(`Aus Text erkannt: ${avg} ${mapUnit(rangeMatch[3])} (Mittelwert aus „${rangeMatch[0]}“)`);
    } else if (singleMatch) {
      setEditQtyInput(singleMatch[1].replace(',', '.'));
      setEditUnitInput(mapUnit(singleMatch[2]));
      setSuggestInfo(`Aus Text erkannt: ${singleMatch[1]} ${mapUnit(singleMatch[2])}`);
    } else {
      setSuggestInfo('Keine Menge/Einheit im eingefügten Text erkannt.');
    }
  };

  const pasteFromClipboardForIngredient = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      parseAndApplyPastedQuantity(txt);
    } catch {
      setSuggestInfo('Bitte kopierten Text direkt in das Mengenfeld einfügen.');
    }
  };

  const saveEnrichedIngredient = async (recipe: Recipe, ingId: string) => {
    const raw = editQtyInput.trim();
    if (!raw) {
      setSuggestInfo('Bitte eine Menge eingeben (z. B. 20 oder 1-4).');
      return;
    }
    const unit = editUnitInput.trim();
    let qty: number | undefined;
    const numCandidate = Number(raw.replace(',', '.'));
    if (Number.isFinite(numCandidate) && numCandidate > 0) {
      qty = numCandidate;
    } else {
      const frac = raw.match(/^(\d+)\s*\/\s*(\d+)$/);
      if (frac && Number(frac[2]) !== 0) {
        qty = Math.round((Number(frac[1]) / Number(frac[2])) * 1000) / 1000;
      }
    }
    const updatedIngredients = recipe.ingredients.map((ing) =>
      ing.id === ingId
        ? {
            ...ing,
            quantity: qty,
            unit: unit || undefined,
            displayQuantity: `${raw}${unit ? ` ${unit}` : ''}`,
            isEnriched: true,
          }
        : ing
    );
    const updated: Recipe = { ...recipe, ingredients: updatedIngredients, updatedAt: new Date().toISOString() };
    await offlineDb.recipes.put(updated);
    pushRecipeToCloud(updated);
    setSelectedRecipe(updated);
    setEditingIngId(null);
    setSuggestInfo(null);
    await loadData();
  };

  const revertEnrichedIngredient = async (recipe: Recipe, ingId: string) => {
    const updatedIngredients = recipe.ingredients.map((ing) =>
      ing.id === ingId
        ? { ...ing, quantity: undefined, unit: undefined, displayQuantity: undefined, isEnriched: false }
        : ing
    );
    const updated: Recipe = { ...recipe, ingredients: updatedIngredients, updatedAt: new Date().toISOString() };
    await offlineDb.recipes.put(updated);
    pushRecipeToCloud(updated);
    setSelectedRecipe(updated);
    await loadData();
  };

  const setRecipeRating = async (recipe: Recipe, nextRating: number) => {
    const finalRating = recipe.rating === nextRating ? undefined : nextRating;
    const updated: Recipe = {
      ...recipe,
      rating: finalRating,
      ratingAverage: finalRating,
      ratingCount: finalRating ? 1 : 0,
      updatedAt: new Date().toISOString(),
    };
    await offlineDb.recipes.put(updated);
    pushRecipeToCloud(updated);
    setSelectedRecipe(updated);
    await loadData();
  };

  const saveRecipePhotoBlob = async (recipeId: string, blob: Blob, sourceOrigin: 'camera' | 'web') => {
    const { thumbDataUrl, detailDataUrl } = await optimizeImageFile(blob);
    const photo: LocalPhoto = {
      id: crypto.randomUUID(),
      recipeId,
      thumbDataUrl,
      detailDataUrl,
      sourceOrigin,
      createdAt: new Date().toISOString(),
      synced: false,
    };
    await offlineDb.photos.where('recipeId').equals(recipeId).delete();
    await offlineDb.photos.put(photo);
    pushPhotoToCloud(photo);
    await loadData();
  };

  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>, recipeId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await saveRecipePhotoBlob(recipeId, file, 'camera');
  };

  const pasteRecipePhotoFromClipboard = async (recipeId: string) => {
    setPhotoPasteMsg(null);
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await saveRecipePhotoBlob(recipeId, blob, 'web');
            setPhotoPasteMsg('Bild aus Zwischenablage gespeichert.');
            return;
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (/^https?:\/\/|^data:image\//i.test(text)) {
          const blob = text.startsWith('data:image/')
            ? await (await fetch(text)).blob()
            : await fetchImageAsBlob(text);
          await saveRecipePhotoBlob(recipeId, blob, 'web');
          setPhotoPasteMsg('Bild aus Link gespeichert.');
          return;
        }
      }
      setPhotoPasteMsg('Kein Bild in der Zwischenablage gefunden (oder direkt Cmd/Strg+V drücken).');
    } catch {
      setPhotoPasteMsg('Zwischenablage blockiert — drücke direkt Cmd+V / Strg+V auf dieser Seite.');
    }
  };

  useEffect(() => {
    if (!selectedRecipe || editingMode || webImgOpen) return;
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (imgItem) {
        const file = imgItem.getAsFile();
        if (file) {
          e.preventDefault();
          await saveRecipePhotoBlob(selectedRecipe.id, file, 'web');
          setPhotoPasteMsg('Bild aus Zwischenablage gespeichert.');
        }
        return;
      }
      const text = e.clipboardData?.getData('text')?.trim() || '';
      if (/^https?:\/\/|^data:image\//i.test(text)) {
        e.preventDefault();
        try {
          const blob = text.startsWith('data:image/')
            ? await (await fetch(text)).blob()
            : await fetchImageAsBlob(text);
          await saveRecipePhotoBlob(selectedRecipe.id, blob, 'web');
          setPhotoPasteMsg('Bild aus Link gespeichert.');
        } catch {
          setPhotoPasteMsg('Kopierter Bild-Link konnte nicht geladen werden.');
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [selectedRecipe, editingMode, webImgOpen]);

  const startProgressTicker = (initialLabel: string, initialPct: number) => {
    const start = Date.now();
    setWebImgProgress({ label: initialLabel, pct: initialPct, seconds: 0 });
    return setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setWebImgProgress((prev) =>
        prev ? { ...prev, seconds: elapsed, pct: Math.min(92, Math.max(prev.pct, prev.pct + 2)) } : null
      );
    }, 500);
  };

  const cancelWebImageOp = () => {
    webImgAbortRef.current?.abort();
    webImgAbortRef.current = null;
    setWebImgLoading(false);
    setWebImgSavingId(null);
    setWebImgProgress(null);
  };

  const executeWebImageSearch = async (searchTerm: string) => {
    webImgAbortRef.current?.abort();
    const controller = new AbortController();
    webImgAbortRef.current = controller;
    setWebImgResults([]);
    setWebImgError(null);
    setWebImgLoading(true);
    const ticker = startProgressTicker('Suche nach den 3 besten Bildern…', 20);
    let lastStage = '';
    try {
      const results = await searchWebImagesForDish(searchTerm, {
        signal: controller.signal,
        onStage: (label, pct) => {
          lastStage = label;
          setWebImgProgress((p) => ({ label, pct, seconds: p?.seconds ?? 0 }));
        },
      });
      setWebImgResults(results);
      if (results.length === 0) {
        setWebImgError(
          `Keine passenden Bilder gefunden. Geprüft: ${lastStage.replace(/^Abgeschlossen\s*/, '') || 'Web-Bildquellen'}.`
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setWebImgError((err as Error).message);
      }
    } finally {
      clearInterval(ticker);
      setWebImgLoading(false);
      setWebImgProgress(null);
    }
  };

  const openWebImageSearch = async (recipe: Recipe) => {
    const query = buildRecipeImageSearchQuery(recipe);
    setWebImgTarget({ kind: 'recipe', recipeId: recipe.id });
    setWebImgOpen(true);
    setWebImgQuery(query);
    await executeWebImageSearch(query);
  };

  const openIngredientIconSearch = async (ingName: string) => {
    if (!navigator.onLine) return;
    const key = normalizeIngredientKey(ingName);
    const term = buildIngredientSearchTerm(key);
    setWebImgTarget({ kind: 'ingredient', key, label: ingName });
    setWebImgOpen(true);
    setWebImgQuery(term);
    await executeWebImageSearch(term);
  };

  const runWebImageSearch = async () => {
    await executeWebImageSearch(webImgQuery);
  };

  const saveWebImageBlob = async (blob: Blob) => {
    if (!webImgTarget) return;
    setWebImgProgress((p) => ({ label: 'Verkleinere Bild & entferne Metadaten…', pct: 75, seconds: p?.seconds ?? 0 }));
    if (webImgTarget.kind === 'ingredient') {
      const dataUrl = await optimizeSquareIcon(blob, 128);
      setWebImgProgress((p) => ({ label: 'Speichere Zutaten-Bildchen…', pct: 95, seconds: p?.seconds ?? 0 }));
      const iconObj = {
        key: webImgTarget.key,
        label: webImgTarget.label,
        dataUrl,
        createdAt: new Date().toISOString(),
      };
      await offlineDb.ingredientIcons.put(iconObj);
      pushIngredientIconToCloud(iconObj);
    } else {
      const { thumbDataUrl, detailDataUrl } = await optimizeImageFile(blob);
      setWebImgProgress((p) => ({ label: 'Speichere lokal…', pct: 95, seconds: p?.seconds ?? 0 }));
      const photo: LocalPhoto = {
        id: crypto.randomUUID(),
        recipeId: webImgTarget.recipeId,
        thumbDataUrl,
        detailDataUrl,
        sourceOrigin: 'web',
        createdAt: new Date().toISOString(),
        synced: false,
      };
      await offlineDb.photos.where('recipeId').equals(webImgTarget.recipeId).delete();
      await offlineDb.photos.put(photo);
      pushPhotoToCloud(photo);
    }
    await loadData();
    setWebImgOpen(false);
  };

  const importPastedUrlOrData = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!/^https?:\/\/|^data:image\//i.test(trimmed)) {
      setWebImgError('In der Zwischenablage wurde kein Bild oder gültiger Bild-Link gefunden.');
      return;
    }
    webImgAbortRef.current?.abort();
    const controller = new AbortController();
    webImgAbortRef.current = controller;
    setWebImgSavingId('clipboard');
    setWebImgError(null);
    const ticker = startProgressTicker('Lade eingefügtes Bild…', 35);
    try {
      const blob = trimmed.startsWith('data:image/')
        ? await (await fetch(trimmed)).blob()
        : await fetchImageAsBlob(trimmed, controller.signal);
      await saveWebImageBlob(blob);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setWebImgError(`Eingefügtes Bild konnte nicht geladen werden: ${(err as Error).message}`);
      }
    } finally {
      clearInterval(ticker);
      setWebImgSavingId(null);
      setWebImgProgress(null);
    }
  };

  const pasteWebImageFromClipboard = async () => {
    setWebImgError(null);
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            setWebImgSavingId('clipboard');
            const ticker = startProgressTicker('Verarbeite kopiertes Bild…', 50);
            try {
              await saveWebImageBlob(blob);
            } finally {
              clearInterval(ticker);
              setWebImgSavingId(null);
              setWebImgProgress(null);
            }
            return;
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        await importPastedUrlOrData(text);
        return;
      }
      setWebImgError('Bitte füge das Bild oder die Bild-URL mit Strg+V / Cmd+V direkt hier ein.');
    } catch {
      setWebImgError('Zwischenablage-Zugriff blockiert — nutze Strg+V / Cmd+V direkt in diesem Fenster.');
    }
  };

  const selectWebImage = async (candidate: WebImageCandidate) => {
    if (!webImgTarget) return;
    webImgAbortRef.current?.abort();
    const controller = new AbortController();
    webImgAbortRef.current = controller;
    setWebImgSavingId(candidate.id);
    setWebImgError(null);
    const ticker = startProgressTicker('Lade Bild herunter…', 25);
    try {
      let blob: Blob;
      try {
        blob = await fetchImageAsBlob(candidate.fullUrl || candidate.thumbUrl, controller.signal);
      } catch (primaryErr) {
        if (candidate.thumbUrl && candidate.thumbUrl !== candidate.fullUrl && (primaryErr as Error).name !== 'AbortError') {
          blob = await fetchImageAsBlob(candidate.thumbUrl, controller.signal);
        } else {
          throw primaryErr;
        }
      }
      await saveWebImageBlob(blob);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setWebImgError(`Bild konnte nicht gespeichert werden: ${(err as Error).message}`);
      }
    } finally {
      clearInterval(ticker);
      setWebImgSavingId(null);
      setWebImgProgress(null);
    }
  };

  const downloadJsonExport = () => {
    const bundle = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appName: 'Rezeptbuch',
      categories: ALL_CATEGORIES,
      recipes,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rezeptbuch-vollstaendig-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addIngredientChip = () => {
    const trimmed = ingredientInput.trim();
    if (!trimmed) return;
    if (!ingredientChips.includes(trimmed)) {
      setIngredientChips([...ingredientChips, trimmed]);
    }
    setIngredientInput('');
  };

  return (
    <div className="min-h-screen pb-28">
      {/* Kopfzeile */}
      <header
        className="sticky top-0 z-20 bg-[#1F4235] text-white px-4 py-3 shadow-sm no-print"
        style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-6 h-6 text-[#A7C4B5]" />
            <div>
              <h1 className="font-bold text-lg leading-tight">
                Rezeptbuch <span className="text-xs font-normal text-[#A7C4B5]">{__APP_VERSION__}</span>
              </h1>
              <p className="text-xs text-[#A7C4B5]">
                {recipes.filter((r) => r.status === 'published').length} Rezepte •{' '}
                {recipes.filter((r) => r.status === 'draft').length} Entwürfe
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {cloudStatus.cloudEnabled && cloudStatus.pinValid && (() => {
              const used = cloudStatus.storageUsedBytes ?? 0;
              const limit = cloudStatus.storageLimitBytes ?? 512 * 1024 * 1024;
              const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 0;
              const usedMb = (used / (1024 * 1024)).toFixed(1);
              const limitMb = Math.round(limit / (1024 * 1024));
              const ringColor = pct >= 90 ? '#F87171' : pct >= 70 ? '#FBBF24' : '#34D399';
              const r = 7;
              const c = 2 * Math.PI * r;
              const dashOffset = c * (1 - pct / 100);
              return (
                <button
                  onClick={syncWithCloud}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[#E5EFE9] text-xs font-medium min-h-0 hover:bg-white/20"
                  title={
                    cloudStatus.storageUsedBytes !== undefined
                      ? `Mit Cloud-Datenbank synchronisieren • Speicher: ${usedMb} MB von ${limitMb} MB genutzt (${pct}%)`
                      : 'Mit Cloud-Datenbank synchronisieren'
                  }
                >
                  {syncingCloud ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-[#A7C4B5]" />
                  )}
                  <span className="hidden sm:inline">{syncingCloud ? 'Sync…' : 'Cloud'}</span>
                  {cloudStatus.storageUsedBytes !== undefined && (
                    <span className="flex items-center gap-1 pl-0.5">
                      <svg className="w-4 h-4 -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
                        <circle cx="9" cy="9" r={r} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" />
                        <circle
                          cx="9"
                          cy="9"
                          r={r}
                          fill="none"
                          stroke={ringColor}
                          strokeWidth="2.5"
                          strokeDasharray={c}
                          strokeDashoffset={dashOffset}
                          strokeLinecap="round"
                        />
                      </svg>
                      <span className="text-[11px] tabular-nums text-[#D4E6DC]">
                        {usedMb}/{limitMb} MB
                      </span>
                    </span>
                  )}
                </button>
              );
            })()}
            {batchState.running && (
              <button
                onClick={() => setTab('import')}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-white text-xs font-semibold min-h-0"
                title="Läuft im Hintergrund – antippen für Details"
              >
                <Globe className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {batchState.processed}/{batchState.totalToProcess}
                </span>
              </button>
            )}
            {!isOnline && (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 text-xs font-medium">
                <WifiOff className="w-3.5 h-3.5" /> Offline
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-5 space-y-5">
        {tab === 'import' && (
          <div className="space-y-5">
            {cloudStatus.cloudEnabled && cloudStatus.pinValid && recipes.length > 0 && (() => {
              const used = cloudStatus.storageUsedBytes ?? 0;
              const limit = cloudStatus.storageLimitBytes ?? 512 * 1024 * 1024;
              const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 0;
              const usedMb = (used / (1024 * 1024)).toFixed(1);
              const limitMb = Math.round(limit / (1024 * 1024));
              const barColor = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-400' : 'bg-emerald-500';
              return (
                <div className="bg-white rounded-2xl border border-[#DCE4DF] p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                  <div className="text-sm flex-1 min-w-[220px] space-y-1.5">
                    <div>
                      <strong className="text-[#1F4235]">Cloud-Datenbank verbunden:</strong>{' '}
                      {cloudStatus.recipeCount ?? 0} Rezepte, {cloudStatus.photoCount ?? 0} Fotos online.
                    </div>
                    {cloudStatus.storageUsedBytes !== undefined && (
                      <div className="space-y-1 max-w-sm">
                        <div className="flex justify-between text-xs text-gray-600">
                          <span>Cloud-Speicher genutzt</span>
                          <span className="font-semibold tabular-nums">
                            {usedMb} MB / {limitMb} MB ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden border border-gray-200">
                          <div className={`h-full ${barColor} transition-all duration-300`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )}
                    {cloudUploadMsg && <p className="text-xs text-[#2F5D50] font-medium">{cloudUploadMsg}</p>}
                  </div>
                  <button
                    onClick={async () => {
                      setCloudUploadMsg('Lade lokalen Bestand in die Cloud hoch…');
                      await pushRecipesBatchToCloud(recipes, undefined, undefined, (done, total) => {
                        setCloudUploadMsg(`Rezepte: ${done}/${total}…`);
                      });
                      for (let i = 0; i < photos.length; i++) {
                        await pushPhotoToCloud(photos[i]);
                        if ((i + 1) % 10 === 0) setCloudUploadMsg(`Fotos: ${i + 1}/${photos.length}…`);
                      }
                      for (const ic of ingredientIcons) {
                        await pushIngredientIconToCloud(ic);
                      }
                      setCloudUploadMsg('Vollständiger lokaler Bestand in die Cloud hochgeladen!');
                      await syncWithCloud();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#1F4235] text-white text-xs font-bold min-h-0"
                  >
                    Lokalen Stand in Cloud hochladen
                  </button>
                </div>
              );
            })()}
            <ImportWizard
              existingRecipes={recipes}
              onImportDone={() => {
                loadData();
                setTab('recipes');
              }}
            />
            <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
              <h2 className="text-lg font-bold">Export & Datensicherung</h2>
              <p className="text-sm text-gray-600">
                Alle Rezepte bleiben jederzeit vollständig in offenen Formaten exportierbar (Round-Trip-Garantie).
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={downloadJsonExport}
                  className="flex items-center gap-2 px-4 py-3 rounded-xl bg-[#1F4235] text-white font-semibold text-sm"
                >
                  <Download className="w-4 h-4" /> Vollständiges JSON (Version 1)
                </button>
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-2 px-4 py-3 rounded-xl border border-gray-300 font-semibold text-sm"
                >
                  <Printer className="w-4 h-4" /> Drucken / PDF
                </button>
              </div>
            </div>
            {recipes.length > 0 && (
              <>
                <BatchImageImporter
                  recipes={recipes}
                  existingPhotoRecipeIds={new Set(photos.map((p) => p.recipeId))}
                  batchState={batchState}
                  onStart={() => startBatch(recipes, new Set(photos.map((p) => p.recipeId)))}
                  onStop={stopBatch}
                />
                <BatchIngredientIconImporter
                  recipes={recipes}
                  existingIconKeys={new Set(ingredientIcons.map((i) => i.key))}
                  onProgress={loadData}
                />
              </>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <SettingsPanel
            recipes={recipes}
            iconByIngKey={iconByIngKey}
            units={managedUnits}
            onUpdateUnits={(next) => {
              setManagedUnits(next);
              saveManagedUnits(next);
            }}
            onMigrateIngredients={async (updatedRecipes) => {
              await offlineDb.recipes.bulkPut(updatedRecipes);
              await pushRecipesBatchToCloud(updatedRecipes);
              await loadData();
            }}
            onSearchIngredientIcon={(ingName) => openIngredientIconSearch(ingName)}
            onDeleteIngredientIcon={async (key) => {
              await offlineDb.ingredientIcons.delete(key);
              deleteIngredientIconFromCloud(key);
              await loadData();
            }}
            onShowIngredientRecipes={(ingKey, label) => {
              setQuery('');
              setIngredientChips([]);
              setSelectedMainCat('');
              setSelectedSourceIds([]);
              setStatusFilter('published');
              setSelectedIngKeyFilter({ key: ingKey, label });
              setSelectedRecipe(null);
              setEditingMode(null);
              setTab('recipes');
            }}
            onSourcesChanged={() => setSourcesVersion((v) => v + 1)}
            calorieOverrides={calorieOverrides}
            onUpdateCalorieOverride={updateCalorieOverride}
            cloudStatus={cloudStatus}
            onSyncCloud={syncWithCloud}
            isOnline={isOnline}
          />
        )}

        {tab === 'recipes' && editingMode && (
          <RecipeEditor
            recipe={editingMode === 'edit' && selectedRecipe ? selectedRecipe : undefined}
            knownUnits={managedUnits}
            knownIngredients={knownIngredients}
            onSave={async (saved) => {
              await offlineDb.recipes.put(saved);
              pushRecipeToCloud(saved);
              await loadData();
              setSelectedRecipe(saved);
              setServings(saved.servings ?? 4);
              setEditingMode(null);
            }}
            onCancel={() => setEditingMode(null)}
          />
        )}

        {tab === 'recipes' && !selectedRecipe && !editingMode && (
          <div className="space-y-4">
            {recipes.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#DCE4DF] p-6 text-center space-y-3">
                <p className="font-semibold text-base">
                  Noch keine Rezepte – importiere deine RezeptFormular.xlsx, um zu starten.
                </p>
                <button
                  onClick={() => setTab('import')}
                  className="px-5 py-3 rounded-xl bg-[#1F4235] text-white font-bold text-sm"
                >
                  Zum Import-Assistenten
                </button>
              </div>
            ) : (
              <>
                {/* Such- und Filterleiste */}
                <div className="bg-white rounded-2xl border border-[#DCE4DF] p-4 space-y-3 shadow-sm">
                  <div className="relative">
                    <Search className="w-5 h-5 text-gray-400 absolute left-3.5 top-3" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Suche (z. B. Germ, Kase, Baguette…)"
                      className="w-full pl-11 pr-4 py-2.5 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#2F5D50]"
                    />
                  </div>

                  {/* Zutatensuche */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ingredientInput}
                      onChange={(e) => setIngredientInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addIngredientChip()}
                      placeholder="Was hast du da? (Zutat hinzufügen)"
                      className="flex-1 px-3.5 py-2 rounded-xl border border-gray-300 text-sm"
                    />
                    <button
                      onClick={addIngredientChip}
                      className="px-4 py-2 rounded-xl bg-[#EEF3F0] text-[#1F4235] font-semibold text-sm"
                    >
                      + Zutat
                    </button>
                  </div>

                  {(ingredientChips.length > 0 || selectedIngKeyFilter) && (
                    <div className="flex flex-wrap gap-2">
                      {selectedIngKeyFilter && (
                        <button
                          onClick={() => setSelectedIngKeyFilter(null)}
                          className="px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-semibold"
                        >
                          Zutat: {selectedIngKeyFilter.label} ({selectedIngKeyFilter.key}) ✕
                        </button>
                      )}
                      {ingredientChips.map((chip) => (
                        <button
                          key={chip}
                          onClick={() => setIngredientChips(ingredientChips.filter((c) => c !== chip))}
                          className="px-3 py-1 rounded-full bg-[#1F4235] text-white text-xs font-medium"
                        >
                          {chip} ✕
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Kategorien, Quellen & Status */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedMainCat}
                      onChange={(e) => setSelectedMainCat(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
                      aria-label="Hauptkategorie filtern"
                    >
                      <option value="">Alle Hauptgruppen</option>
                      {MAIN_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>

                    {sourceGroups.length > 0 && (
                      <div className="relative" ref={sourceDropdownRef}>
                        <button
                          type="button"
                          onClick={() => setSourceDropdownOpen((v) => !v)}
                          aria-expanded={sourceDropdownOpen}
                          aria-haspopup="listbox"
                          className={`px-3.5 py-2 rounded-xl text-sm font-medium border flex items-center gap-1.5 ${
                            selectedSourceIds.length > 0
                              ? 'bg-[#1F4235] border-[#1F4235] text-white'
                              : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          <span>
                            {selectedSourceIds.length === 0
                              ? 'Quellen: Alle'
                              : selectedSourceIds.length === 1
                                ? `Quelle: ${sourceGroups.find((g) => g.id === selectedSourceIds[0])?.label ?? '1 gewählt'}`
                                : `Quellen: ${selectedSourceIds.length} gewählt`}
                          </span>
                          <span className="text-xs opacity-80">▾</span>
                        </button>

                        {sourceDropdownOpen && (
                          <div className="absolute left-0 mt-1.5 w-72 max-w-[85vw] bg-white rounded-xl border border-gray-200 shadow-lg z-30 p-2 space-y-1">
                            <div className="flex items-center justify-between px-2 py-1 border-b border-gray-100">
                              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={selectedSourceIds.length === 0}
                                  onChange={() => setSelectedSourceIds([])}
                                  className="rounded border-gray-300 text-[#1F4235] focus:ring-[#2F5D50]"
                                />
                                Alle Quellen durchsuchen
                              </label>
                              <button
                                type="button"
                                onClick={() => setSourceDropdownOpen(false)}
                                className="text-xs text-[#2F5D50] font-semibold px-1.5 py-0.5 rounded hover:bg-[#EEF3F0]"
                              >
                                Fertig
                              </button>
                            </div>
                            <div className="max-h-60 overflow-y-auto space-y-0.5 pt-0.5">
                              {sourceGroups.map((grp) => {
                                const checked = selectedSourceIds.includes(grp.id);
                                return (
                                  <label
                                    key={grp.id}
                                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[#F7F8F6] cursor-pointer text-sm"
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleSourceId(grp.id)}
                                        className="rounded border-gray-300 text-[#1F4235] focus:ring-[#2F5D50]"
                                      />
                                      <span className="truncate text-gray-800">{grp.label}</span>
                                    </span>
                                    <span className="text-xs text-gray-500 shrink-0">{grp.count}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      onClick={() => setStatusFilter((s) => (s === 'published' ? 'draft' : 'published'))}
                      className={`px-3.5 py-2 rounded-xl text-sm font-medium border ${
                        statusFilter === 'draft'
                          ? 'bg-amber-100 border-amber-400 text-amber-900'
                          : 'bg-white border-gray-300 text-gray-700'
                      }`}
                    >
                      {statusFilter === 'draft' ? 'Zeige: Entwürfe' : 'Zeige: Freigegeben'}
                    </button>
                  </div>
                </div>

                {/* Ergebnisliste */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-xs text-gray-500">
                    {hits.length} Treffer {!hasActiveSearch ? '• zufällige Ideen (wechselt alle 15s)' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {!hasActiveSearch && (
                      <button
                        onClick={() => setShuffleSeed((s) => s + 1)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-xs font-semibold min-h-0"
                        title="Sofort neue Rezeptideen anzeigen"
                      >
                        <Shuffle className="w-3.5 h-3.5" /> Neue Ideen
                      </button>
                    )}
                    <button
                      onClick={() => setEditingMode('new')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-bold min-h-0"
                    >
                      <Plus className="w-4 h-4" /> Neues Rezept
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {hits.slice(0, 60).map(({ recipe, missingIngredients }) => {
                    const photo = photoByRecipeId.get(recipe.id);
                    const catName = ALL_CATEGORIES.find((c) => c.id === recipe.categoryId)?.name ?? '';
                    const calInfo = calculateRecipeCalories(recipe, calorieOverrides);
                    const calBadgeClass =
                      calInfo?.trafficLight === 'green'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : calInfo?.trafficLight === 'yellow'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-red-50 text-red-700 border-red-200';
                    return (
                      <button
                        key={recipe.id}
                        onClick={() => openRecipe(recipe)}
                        className="text-left bg-white rounded-2xl border border-[#DCE4DF] p-3.5 flex gap-3.5 hover:border-[#2F5D50] transition shadow-xs"
                      >
                        <div className="relative w-20 h-20 rounded-xl bg-[#EEF3F0] shrink-0 overflow-hidden flex items-center justify-center text-[#2F5D50]">
                          {photo ? (
                            <>
                              <img src={photo.thumbDataUrl} alt={recipe.title} className="w-full h-full object-cover" />
                              {photo.sourceOrigin === 'web' && (
                                <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold tracking-wide uppercase">
                                  Beispiel
                                </span>
                              )}
                            </>
                          ) : (
                            <ChefHat className="w-7 h-7 opacity-60" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#2F5D50]">
                              {catName}
                            </span>
                            {recipe.status === 'draft' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                Entwurf
                              </span>
                            )}
                          </div>
                          <h3 className="font-bold text-[#1A241E] line-clamp-2 leading-snug mt-0.5">
                            {recipe.title}
                          </h3>
                          <div className="flex items-center gap-2 mt-1.5 text-xs text-gray-500">
                            {recipe.rating && (
                              <span className="flex items-center gap-0.5 text-amber-600 font-semibold">
                                <Star className="w-3.5 h-3.5 fill-amber-500" /> {recipe.rating}
                              </span>
                            )}
                            <span>{recipe.ingredients.length} Zutaten</span>
                            {calInfo && (
                              <span
                                className={`ml-auto px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums shrink-0 ${calBadgeClass}`}
                                title={`${calInfo.totalKcal} kcal gesamt (${calInfo.divisor} ${calInfo.unitLabel}) • ${calInfo.countedIngredients}/${calInfo.totalIngredients} Zutaten berechnet`}
                              >
                                {calInfo.isEstimate ? '~' : ''}
                                {calInfo.perUnitKcal} kcal/{calInfo.unitLabel}
                              </span>
                            )}
                          </div>
                          {missingIngredients.length > 0 && (
                            <p className="text-xs text-amber-700 mt-1">
                              Fehlt: {missingIngredients.join(', ')}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* Rezept-Detailansicht */}
        {tab === 'recipes' && selectedRecipe && !editingMode && (
          <article className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <button
                onClick={() => setSelectedRecipe(null)}
                className="px-3.5 py-2 rounded-xl border border-gray-300 text-sm font-medium"
              >
                ← Zurück zur Liste
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingMode('edit')}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-semibold"
                >
                  <Pencil className="w-4 h-4" /> Bearbeiten
                </button>
                <button
                  onClick={() => setCookModeOpen(true)}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1F4235] text-white font-bold text-sm shadow"
                >
                  <ChefHat className="w-4 h-4" /> Kochmodus starten
                </button>
              </div>
            </div>

            {/* Titel & Foto */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#2F5D50] font-semibold">
                <span>{ALL_CATEGORIES.find((c) => c.id === selectedRecipe.categoryId)?.name}</span>
                {selectedRecipe.externalId && <span>• #{selectedRecipe.externalId}</span>}
                {selectedRecipe.source?.url ? (
                  <a
                    href={selectedRecipe.source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-gray-600"
                  >
                    Quelle: {selectedRecipe.source.name}
                  </a>
                ) : selectedRecipe.source?.name ? (
                  <span className="text-gray-600">Quelle: {selectedRecipe.source.name}</span>
                ) : (
                  <span className="text-gray-500">• {getRecipeSourceGroup(selectedRecipe).label}</span>
                )}
                {selectedRecipe.source?.author && (
                  <span className="text-gray-600">• Autor: {selectedRecipe.source.author}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-bold text-[#1A241E]">{selectedRecipe.title}</h2>
                <div className="flex items-center gap-1" role="group" aria-label="Bewertung">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (selectedRecipe.rating ?? 0) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRecipeRating(selectedRecipe, star)}
                        className="p-1 rounded-lg hover:scale-110 transition-transform min-h-0"
                        title={
                          selectedRecipe.rating === star
                            ? `Bewertung (${star} Sterne) zurücksetzen`
                            : `${star} ${star === 1 ? 'Stern' : 'Sterne'} vergeben`
                        }
                        aria-label={`${star} ${star === 1 ? 'Stern' : 'Sterne'}`}
                      >
                        <svg viewBox="0 0 24 24" className="w-7 h-7">
                          <polygon
                            points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
                            fill={active ? '#F59E0B' : 'none'}
                            stroke={active ? '#D97706' : '#9CA3AF'}
                            strokeWidth="1.8"
                            strokeLinejoin="round"
                            strokeDasharray={active ? undefined : '2.5 2'}
                          />
                        </svg>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Foto oder Kamera-Aufnahme */}
              <div className="relative rounded-2xl overflow-hidden bg-[#EEF3F0] border border-[#DCE4DF]">
                {photoByRecipeId.get(selectedRecipe.id) ? (
                  <>
                    <img
                      src={photoByRecipeId.get(selectedRecipe.id)!.detailDataUrl}
                      alt={selectedRecipe.title}
                      className="w-full max-h-72 object-cover"
                    />
                    {photoByRecipeId.get(selectedRecipe.id)!.sourceOrigin === 'web' && (
                      <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-black/75 text-white text-xs font-bold tracking-wide uppercase shadow">
                        Beispiel
                      </span>
                    )}
                  </>
                ) : (
                  <div className="pt-8 pb-16 flex flex-col items-center justify-center text-gray-500 text-sm">
                    <ChefHat className="w-10 h-10 mb-2 opacity-40" />
                    <span>Noch kein Foto vorhanden</span>
                  </div>
                )}
                <div className="no-print absolute bottom-3 right-3 flex items-center gap-2">
                  <button
                    onClick={() => openWebImageSearch(selectedRecipe)}
                    disabled={!isOnline}
                    title="Bild im Netz suchen"
                    aria-label="Bild im Netz suchen"
                    className="p-2.5 rounded-xl bg-white/95 text-[#1F4235] shadow hover:bg-white disabled:opacity-50"
                  >
                    <Globe className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => pasteRecipePhotoFromClipboard(selectedRecipe.id)}
                    title="Bild oder Link aus Zwischenablage einfügen (Cmd/Strg+V)"
                    aria-label="Bild oder Link aus Zwischenablage einfügen"
                    className="p-2.5 rounded-xl bg-white/95 text-[#1F4235] shadow hover:bg-white"
                  >
                    <ClipboardPaste className="w-5 h-5" />
                  </button>
                  <label
                    title="Foto aufnehmen"
                    aria-label="Foto aufnehmen"
                    className="p-2.5 rounded-xl bg-white/95 text-[#1F4235] shadow hover:bg-white cursor-pointer flex items-center justify-center"
                  >
                    <Camera className="w-5 h-5" />
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => handlePhotoCapture(e, selectedRecipe.id)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              {photoPasteMsg && (
                <p className="no-print text-xs text-[#1F4235] bg-[#EEF3F0] border border-[#DCE4DF] px-3 py-2 rounded-xl">
                  {photoPasteMsg}
                </p>
              )}
            </div>

            {/* Portionsskalierung (FR-104 & URS 10.1 Ehrliche Anzeige) */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-[#F7F8F6] border border-gray-200">
              <div>
                <span className="font-semibold text-sm">
                  Portionen {selectedRecipe.yieldText ? `(${selectedRecipe.yieldText})` : ''}
                </span>
                {selectedRecipe.servings ? (
                  <span className="ml-2 text-xs text-gray-500">(Basis: {selectedRecipe.servings})</span>
                ) : (
                  <span className="ml-2 text-xs text-gray-500">nicht angegeben</span>
                )}
              </div>
              {selectedRecipe.servings ? (
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setServings((s) => Math.max(1, s - 1))}
                    className="p-2 rounded-lg bg-white border border-gray-300"
                    aria-label="Portion verringern"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-bold text-lg w-8 text-center">{servings}</span>
                  <button
                    onClick={() => setServings((s) => Math.min(100, s + 1))}
                    className="p-2 rounded-lg bg-white border border-gray-300"
                    aria-label="Portion erhöhen"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setEditingMode('edit')}
                  className="no-print text-xs font-semibold text-[#1F4235] bg-white border border-gray-300 rounded-lg px-3 py-1.5 min-h-0"
                >
                  Basis festlegen
                </button>
              )}
            </div>

            {/* Zutaten */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold">Zutaten</h3>
                  {(() => {
                    const calInfo = calculateRecipeCalories(selectedRecipe, calorieOverrides);
                    if (!calInfo) return null;
                    const badgeCls =
                      calInfo.trafficLight === 'green'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : calInfo.trafficLight === 'yellow'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-red-50 text-red-700 border-red-200';
                    return (
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold tabular-nums ${badgeCls}`}
                        title={`${calInfo.countedIngredients} von ${calInfo.totalIngredients} Zutaten berechnet`}
                      >
                        {calInfo.isEstimate ? '~' : ''}
                        {calInfo.perUnitKcal} kcal/{calInfo.unitLabel} · {calInfo.totalKcal} kcal gesamt
                      </span>
                    );
                  })()}
                </div>
                {selectedRecipe.ingredients.some((i) => i.isEnriched) && (
                  <span className="text-xs text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg font-medium">
                    + Blau = nachträglich ergänzt (Original unverändert)
                  </span>
                )}
              </div>
              <ul className="divide-y divide-gray-100">
                {selectedRecipe.ingredients
                  .filter((ing) => {
                    const hasQty = ing.quantity !== undefined || Boolean(ing.displayQuantity);
                    return hasQty || !isNonIngredientMetadata(ing.name);
                  })
                  .map((ing) => {
                    const base = selectedRecipe.servings || 4;
                    const scaled =
                      ing.quantity !== undefined ? Math.round(ing.quantity * (servings / base) * 100) / 100 : undefined;
                    const isEditing = editingIngId === ing.id;
                    const parts = splitIngredientParts(ing, scaled);
                    const hasQty = Boolean(parts.qtyText);
                    const ingIconUrl = iconByIngKey.get(normalizeIngredientKey(parts.name));
                    const anyHasIcon = selectedRecipe.ingredients.some((i) =>
                      iconByIngKey.has(normalizeIngredientKey(splitIngredientParts(i).name))
                    );
                    const ingCal = calculateIngredientCalories(
                      scaled !== undefined ? { ...ing, quantity: scaled, unit: parts.unit, name: parts.name } : ing,
                      calorieOverrides
                    );
                    return (
                      <li
                        key={ing.id}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openIngredientIconSearch(parts.name);
                        }}
                        onTouchStart={() => {
                          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = setTimeout(() => {
                            openIngredientIconSearch(parts.name);
                          }, 550);
                        }}
                      onTouchEnd={() => {
                        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                      }}
                      onTouchMove={() => {
                        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                      }}
                      className="py-2 flex flex-col gap-2 text-sm sm:text-base select-none sm:select-text"
                      title="Rechtsklick oder lange antippen, um ein anderes Bildchen zu wählen"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        {ingIconUrl ? (
                          <button
                            type="button"
                            onClick={() => setZoomedIngKey((prev) => (prev === ing.id ? null : ing.id))}
                            className="relative shrink-0 min-h-0 p-0 rounded-full focus:outline-none"
                            title="Bild vergrößern"
                          >
                            <img
                              src={ingIconUrl}
                              alt={parts.name}
                              className={`w-10 h-10 rounded-full object-cover border border-gray-200 bg-[#EEF3F0] transition-transform duration-150 hover:scale-[2.4] hover:z-30 hover:shadow-xl relative ${
                                zoomedIngKey === ing.id ? 'scale-[2.6] z-30 shadow-xl ring-2 ring-[#1F4235]' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          anyHasIcon && <span className="w-10 h-10 shrink-0" aria-hidden="true" />
                        )}
                        <span
                          className={`font-semibold w-12 sm:w-14 text-right tabular-nums shrink-0 ${
                            ing.isEnriched ? 'text-blue-700' : 'text-[#1F4235]'
                          }`}
                        >
                          {ing.isEnriched && '+ '}
                          {parts.qtyText}
                        </span>
                        <span
                          className={`w-16 sm:w-20 shrink-0 text-sm truncate ${
                            ing.isEnriched ? 'text-blue-700 font-medium' : 'text-[#1F4235]/85 font-medium'
                          }`}
                          title={parts.unit || undefined}
                        >
                          {parts.unit}
                        </span>
                        <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="font-medium text-[#1A241E]">{parts.name}</span>
                          {parts.note && <span className="text-xs sm:text-sm text-gray-500">{parts.note}</span>}
                        </div>
                        {ingCal.kcal !== null && ingCal.kcal > 0 ? (
                          <span className="text-xs text-gray-400 tabular-nums shrink-0" title={`${ingCal.gramsUsed ?? '?'} g/ml`}>
                            {ingCal.kcal} kcal
                          </span>
                        ) : (
                          !ingCal.isZeroCalorie &&
                          hasQty &&
                          !isEditing && (
                            <button
                              type="button"
                              onClick={() => setCalorieModalTarget({ key: ingCal.key, label: parts.name })}
                              className="no-print text-[11px] text-gray-400 hover:text-[#1F4235] px-1.5 py-0.5 rounded border border-dashed border-gray-300 min-h-0 shrink-0"
                              title="Kalorien im Internet suchen oder eintragen"
                            >
                              + kcal
                            </button>
                          )
                        )}
                        {!hasQty && !isEditing && (
                          <button
                            onClick={() => {
                              setEditingIngId(ing.id);
                              setEditQtyInput('');
                              setEditUnitInput('g');
                              setSuggestInfo(null);
                            }}
                            className="no-print text-xs text-blue-700 hover:underline px-2 py-1 min-h-0"
                          >
                            + Menge
                          </button>
                        )}
                        {ing.isEnriched && !isEditing && (
                          <button
                            onClick={() => revertEnrichedIngredient(selectedRecipe, ing.id)}
                            className="no-print text-xs text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg px-2.5 py-1 font-medium min-h-0 shrink-0"
                            title="Ergänzte Menge löschen"
                          >
                            ✕ Löschen
                          </button>
                        )}
                      </div>
                      {isEditing && (
                        <div className="no-print space-y-1.5 pl-0 sm:pl-[95px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={editQtyInput}
                              onChange={(e) => setEditQtyInput(e.target.value)}
                              placeholder="Menge (z. B. 20)"
                              className="w-28 px-2.5 py-1.5 rounded-lg border border-blue-300 text-sm min-h-0"
                            />
                            <select
                              value={editUnitInput}
                              onChange={(e) => setEditUnitInput(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg border border-blue-300 text-sm bg-white min-h-0"
                            >
                              <option value="g">g</option>
                              <option value="dag">dag</option>
                              <option value="ml">ml</option>
                              <option value="EL">EL</option>
                              <option value="TL">TL</option>
                              <option value="Stück">Stück</option>
                              <option value="Prise">Prise</option>
                              <option value="">(ohne)</option>
                            </select>
                            <button
                              onClick={() => fetchIngredientSuggestion(selectedRecipe.title, ing.name)}
                              disabled={suggestLoading || !isOnline}
                              className="px-2.5 py-1.5 rounded-lg bg-[#EEF3F0] text-[#1F4235] border border-[#C8D7CE] text-xs font-semibold min-h-0 disabled:opacity-50"
                            >
                              {suggestLoading ? 'Suche…' : '🌐 Web-Vorschlag'}
                            </button>
                            <a
                              href={`https://www.google.com/search?q=${encodeURIComponent(
                                `${selectedRecipe.title} ${ing.name} Menge`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1.5 text-xs text-blue-700 hover:underline min-h-0"
                            >
                              Google ↗
                            </a>
                            <button
                              onClick={pasteFromClipboardForIngredient}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-xs font-semibold min-h-0"
                              title="Kopierten Google-AI-Text automatisch erkennen"
                            >
                              📋 Einfügen
                            </button>
                            <button
                              onClick={() => saveEnrichedIngredient(selectedRecipe, ing.id)}
                              className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold min-h-0"
                            >
                              Speichern
                            </button>
                            <button
                              onClick={() => {
                                setEditingIngId(null);
                                setSuggestInfo(null);
                              }}
                              className="px-2 py-1.5 text-xs text-gray-500 min-h-0"
                            >
                              Abbrechen
                            </button>
                          </div>
                          {suggestInfo && (
                            <p className="text-xs text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg">{suggestInfo}</p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Zubereitung */}
            <section className="space-y-3">
              <h3 className="text-lg font-bold">Zubereitung</h3>
              <ol className="space-y-3">
                {selectedRecipe.steps
                  .filter((step) => !/^\s*nicht\s*im\s*access(?:\s*\d+)?\s*$/i.test(step.text))
                  .map((step, idx) => (
                  <li key={step.id} className="p-3.5 rounded-xl bg-[#F7F8F6] text-sm sm:text-base leading-relaxed">
                    <span className="font-bold text-[#1F4235] mr-2">{idx + 1}.</span>
                    {step.text}
                  </li>
                ))}
              </ol>
            </section>

            {(() => {
              const metaLines = selectedRecipe.ingredients
                .filter(
                  (ing) =>
                    ing.quantity === undefined &&
                    !ing.displayQuantity &&
                    isNonIngredientMetadata(ing.name) &&
                    !/nicht\s*im\s*access/i.test(ing.name)
                )
                .map((ing) => ing.name.trim());
              const dateLines = metaLines.filter((l) => /^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(l) || /^\d{2}$/.test(l));
              const noteLines = metaLines.filter((l) => !/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(l) && !/^\d{2}$/.test(l));
              if (!selectedRecipe.notes && metaLines.length === 0) return null;
              return (
                <section className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm space-y-1.5">
                  <strong className="block">Notizen / Tipp:</strong>
                  {selectedRecipe.notes && <div className="whitespace-pre-line">{selectedRecipe.notes}</div>}
                  {noteLines.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                  {dateLines.length > 0 && (
                    <div className="text-xs text-amber-900/80">Gekocht am: {dateLines.join(', ')}</div>
                  )}
                </section>
              );
            })()}
          </article>
        )}
      </main>

      {/* Persistente Timer-Leiste */}
      <TimerBar />

      {/* Untere Tab-Leiste (iPhone-first) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-gray-200 px-2 py-1 no-print"
        style={{ paddingBottom: 'calc(0.25rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="max-w-xl mx-auto grid grid-cols-3 gap-1">
          <button
            onClick={() => {
              setTab('recipes');
              setSelectedRecipe(null);
              setEditingMode(null);
            }}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'recipes' ? 'text-[#1F4235] bg-[#EEF3F0]' : 'text-gray-500'
            }`}
          >
            <BookOpen className="w-5 h-5 mb-0.5" />
            Rezepte
          </button>
          <button
            onClick={() => setTab('import')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'import' ? 'text-[#1F4235] bg-[#EEF3F0]' : 'text-gray-500'
            }`}
          >
            <FileSpreadsheet className="w-5 h-5 mb-0.5" />
            Import / Export
          </button>
          <button
            onClick={() => setTab('settings')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'settings' ? 'text-[#1F4235] bg-[#EEF3F0]' : 'text-gray-500'
            }`}
          >
            <Settings className="w-5 h-5 mb-0.5" />
            Einstellungen
          </button>
        </div>
      </nav>

      {webImgOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
          onPaste={async (e) => {
            const items = Array.from(e.clipboardData?.items ?? []);
            const imgItem = items.find((it) => it.type.startsWith('image/'));
            if (imgItem) {
              e.preventDefault();
              const file = imgItem.getAsFile();
              if (file) {
                setWebImgSavingId('clipboard');
                const ticker = startProgressTicker('Verarbeite eingefügtes Bild…', 50);
                try {
                  await saveWebImageBlob(file);
                } finally {
                  clearInterval(ticker);
                  setWebImgSavingId(null);
                  setWebImgProgress(null);
                }
              }
              return;
            }
            const text = e.clipboardData?.getData('text') || '';
            if (/^https?:\/\/|^data:image\//i.test(text.trim())) {
              e.preventDefault();
              await importPastedUrlOrData(text);
            }
          }}
        >
          <div className="bg-white w-full max-w-2xl rounded-t-2xl sm:rounded-2xl p-5 max-h-[88vh] overflow-y-auto space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-[#1A241E]">
                {webImgTarget?.kind === 'ingredient'
                  ? `Bildchen für „${webImgTarget.key}“ wählen`
                  : 'Passendes Bild im Netz suchen'}
              </h2>
              <button
                onClick={() => {
                  cancelWebImageOp();
                  setWebImgOpen(false);
                }}
                className="p-2 rounded-lg hover:bg-gray-100"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="search"
                value={webImgQuery}
                onChange={(e) => setWebImgQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runWebImageSearch()}
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                placeholder="Suchbegriff (z. B. Speisename)..."
              />
              <button
                onClick={runWebImageSearch}
                disabled={webImgLoading}
                className="px-4 py-2.5 rounded-xl bg-[#1F4235] text-white font-semibold text-sm"
              >
                Suchen
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
                  webImgQuery.trim() || selectedRecipe?.title || ''
                )}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-lg bg-[#EEF3F0] text-[#1F4235] border border-[#C8D7CE] font-semibold hover:bg-[#E1EBE5]"
              >
                Google Bilder ↗
              </a>
              <button
                type="button"
                onClick={pasteWebImageFromClipboard}
                disabled={webImgSavingId !== null}
                className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold hover:bg-blue-100 disabled:opacity-50"
              >
                📋 Bild / Link einfügen (Cmd/Strg+V)
              </button>
            </div>

            {webImgProgress && (
              <div className="p-3.5 rounded-xl bg-[#EEF3F0] border border-[#DCE4DF] space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-[#1F4235]">
                  <span>
                    {webImgProgress.label} ({webImgProgress.seconds}s)
                  </span>
                  <button
                    onClick={cancelWebImageOp}
                    className="text-red-700 hover:underline font-semibold min-h-0 py-0.5 px-1"
                  >
                    Abbrechen
                  </button>
                </div>
                <div className="w-full h-2.5 bg-white rounded-full overflow-hidden border border-[#DCE4DF]">
                  <div
                    className="h-full bg-[#1F4235] transition-all duration-300"
                    style={{ width: `${webImgProgress.pct}%` }}
                  />
                </div>
              </div>
            )}
            {webImgError && <p className="text-sm text-amber-800 bg-amber-50 p-3 rounded-xl">{webImgError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {webImgResults.map((item) => (
                <button
                  key={item.id}
                  onClick={() => selectWebImage(item)}
                  disabled={webImgSavingId !== null}
                  className="text-left rounded-xl border border-gray-200 overflow-hidden hover:border-[#1F4235] transition flex flex-col bg-[#F7F8F6] disabled:opacity-60"
                >
                  <div className="aspect-[4/3] w-full bg-gray-200 overflow-hidden">
                    <img
                      src={item.thumbUrl}
                      alt={item.title}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  </div>
                  <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                    <p className="text-xs font-semibold text-[#1A241E] line-clamp-2">{item.title}</p>
                    <p className="text-[11px] text-gray-500 truncate">
                      {webImgSavingId === item.id ? 'Wird optimiert & gespeichert…' : `Quelle: ${item.sourceName}`}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-gray-500 flex-1">
                Ausgewählte Bilder werden automatisch verkleinert, von Metadaten bereinigt und lokal gespeichert. Bitte
                beachte bei fremden Bildern die jeweiligen Bildrechte.
              </p>
              {webImgTarget?.kind === 'ingredient' && iconByIngKey.has(webImgTarget.key) && (
                <button
                  type="button"
                  onClick={async () => {
                    await offlineDb.ingredientIcons.delete(webImgTarget.key);
                    deleteIngredientIconFromCloud(webImgTarget.key);
                    await loadData();
                    setWebImgOpen(false);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100 shrink-0 min-h-0"
                >
                  ✕ Vorhandenes Bildchen löschen
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {cloudStatus.cloudEnabled && cloudStatus.pinRequired && !cloudStatus.pinValid && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-[#1F4235]">
              <Lock className="w-6 h-6" />
              <h2 className="text-lg font-bold">Haushalts-PIN erforderlich</h2>
            </div>
            <p className="text-sm text-gray-600">
              Bitte gib die gemeinsame Haushalts-PIN ein, um die Rezepte zu laden und zu bearbeiten.
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setSavedHouseholdPin(pinInput);
                  syncWithCloud();
                }
              }}
              placeholder="PIN eingeben..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
            />
            <button
              onClick={() => {
                setSavedHouseholdPin(pinInput);
                syncWithCloud();
              }}
              className="w-full py-3 rounded-xl bg-[#1F4235] text-white font-bold text-sm"
            >
              Entsperren & Synchronisieren
            </button>
          </div>
        </div>
      )}

      {cookModeOpen && selectedRecipe && (
        <CookMode
          recipe={selectedRecipe}
          servings={servings}
          recipePhotoUrl={photoByRecipeId.get(selectedRecipe.id)?.detailDataUrl}
          ingredientIcons={iconByIngKey}
          onClose={() => setCookModeOpen(false)}
          onFinished={async () => {
            await offlineDb.recipes.update(selectedRecipe.id, {
              cookedCount: (selectedRecipe.cookedCount ?? 0) + 1,
              lastCookedAt: new Date().toISOString(),
            });
            setCookModeOpen(false);
            loadData();
          }}
        />
      )}

      {calorieModalTarget && (
        <CalorieLookupModal
          ingKey={calorieModalTarget.key}
          label={calorieModalTarget.label}
          currentEntry={lookupCalorieEntry(calorieModalTarget.label, calorieOverrides).entry}
          hasOverride={Boolean(calorieOverrides[calorieModalTarget.key])}
          isOnline={isOnline}
          onSave={updateCalorieOverride}
          onClose={() => setCalorieModalTarget(null)}
        />
      )}
    </div>
  );
}
