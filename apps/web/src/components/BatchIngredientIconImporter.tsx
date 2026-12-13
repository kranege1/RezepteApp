import { useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Play, Square } from 'lucide-react';
import type { Recipe } from '@rezepte/shared';
import { offlineDb } from '../db/offlineDb';
import { optimizeSquareIcon } from '../utils/imageOptimizer';
import { fetchImageAsBlob, searchWebImagesForDish, searchWikipediaIngredientImage } from '../utils/imageSearch';
import { buildIngredientSearchTerm, isNonIngredientMetadata, normalizeIngredientKey } from '../utils/ingredientHelper';
import { pushIngredientIconToCloud } from '../utils/cloudSync';

interface BatchIngredientIconImporterProps {
  recipes: Recipe[];
  existingIconKeys: Set<string>;
  onProgress: () => void;
}

export function BatchIngredientIconImporter({
  recipes,
  existingIconKeys,
  onProgress,
}: BatchIngredientIconImporterProps) {
  const [minCount, setMinCount] = useState(4);

  const uniqueIngredients = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const r of recipes) {
      if (r.status === 'deleted') continue;
      for (const ing of r.ingredients) {
        if (isNonIngredientMetadata(ing.name)) continue;
        const key = normalizeIngredientKey(ing.name);
        if (key.length < 2 || key.length > 35 || isNonIngredientMetadata(key)) continue;
        const prev = map.get(key);
        if (prev) {
          prev.count += 1;
        } else {
          map.set(key, { label: ing.name, count: 1 });
        }
      }
    }
    return Array.from(map.entries())
      .map(([key, v]) => ({ key, label: v.label, count: v.count }))
      .filter((item) => item.count >= minCount)
      .sort((a, b) => b.count - a.count);
  }, [recipes, minCount]);

  const missingIngredients = useMemo(
    () => uniqueIngredients.filter((item) => !existingIconKeys.has(item.key)),
    [uniqueIngredients, existingIconKeys]
  );

  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [savedCount, setSavedCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [totalToProcess, setTotalToProcess] = useState(0);
  const [currentName, setCurrentName] = useState('');
  const stopRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const startBatch = async () => {
    const queue = missingIngredients;
    if (queue.length === 0) return;

    stopRef.current = false;
    setStopping(false);
    setRunning(true);
    setProcessed(0);
    setSavedCount(0);
    setSkippedCount(0);
    setTotalToProcess(queue.length);

    let saved = 0;
    let skipped = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      const item = queue[i];
      setCurrentName(item.key);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const cleanTerm = buildIngredientSearchTerm(item.key);
        const wikiHit = await searchWikipediaIngredientImage(cleanTerm, controller.signal);
        const results = wikiHit
          ? [wikiHit]
          : await searchWebImagesForDish(`${cleanTerm} -rezept -kuchen -torte -plätzchen -keks`, {
              signal: controller.signal,
            });
        let stored = false;
        for (const candidate of results) {
          if (stopRef.current) break;
          try {
            let blob: Blob;
            try {
              blob = await fetchImageAsBlob(candidate.thumbUrl || candidate.fullUrl, controller.signal);
            } catch {
              if (stopRef.current || !candidate.fullUrl || candidate.fullUrl === candidate.thumbUrl) continue;
              blob = await fetchImageAsBlob(candidate.fullUrl, controller.signal);
            }
            const dataUrl = await optimizeSquareIcon(blob, 128);
            const iconObj = {
              key: item.key,
              label: item.label,
              dataUrl,
              createdAt: new Date().toISOString(),
            };
            await offlineDb.ingredientIcons.put(iconObj);
            pushIngredientIconToCloud(iconObj);
            stored = true;
            break;
          } catch {
            if (stopRef.current) break;
          }
        }
        if (stored) saved++;
        else if (!stopRef.current) skipped++;
      } catch {
        if (!stopRef.current) skipped++;
      }

      if (stopRef.current) break;
      setProcessed(i + 1);
      setSavedCount(saved);
      setSkippedCount(skipped);
      if ((i + 1) % 5 === 0 || i === queue.length - 1) {
        onProgress();
      }

      if (!stopRef.current && i < queue.length - 1) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 800);
          controller.signal.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    }

    abortRef.current = null;
    onProgress();
    setRunning(false);
    setStopping(false);
    setCurrentName('');
  };

  const pct = totalToProcess > 0 ? Math.round((processed / totalToProcess) * 100) : 0;

  return (
    <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="p-3 rounded-xl bg-[#EEF3F0] text-[#1F4235]">
          <ImageIcon className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#1A241E]">Zutaten-Bildchen laden (einmalig)</h2>
          <p className="text-sm text-gray-600">
            Erkannt: <strong>{uniqueIngredients.length}</strong> Grundzutaten (ab {minCount}× Verwendung). Für{' '}
            <strong>{missingIngredients.length}</strong> fehlt noch ein Mini-Bildchen (128×128 px, je ca. 4 KB).
          </p>
          <div className="flex items-center gap-2 mt-2 text-xs font-medium text-[#1F4235]">
            <span>Mindesthäufigkeit:</span>
            <select
              value={minCount}
              onChange={(e) => setMinCount(Number(e.target.value))}
              disabled={running}
              className="px-2.5 py-1 rounded-lg border border-gray-300 bg-white text-xs min-h-0"
            >
              <option value={5}>≥ 5 Rezepte (Top-Zutaten)</option>
              <option value={4}>≥ 4 Rezepte (Empfohlen ~200)</option>
              <option value={2}>≥ 2 Rezepte</option>
              <option value={1}>Alle (auch einmalige)</option>
            </select>
          </div>
        </div>
      </div>

      {running && (
        <div className="p-3.5 rounded-xl bg-[#EEF3F0] border border-[#DCE4DF] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#1F4235]">
            <span className="truncate pr-2">
              {processed} / {totalToProcess} ({pct}%) – {currentName}
            </span>
            <span className="shrink-0">
              ✓ {savedCount} • ✕ {skippedCount}
            </span>
          </div>
          <div className="w-full h-3 bg-white rounded-full overflow-hidden border border-[#DCE4DF]">
            <div className="h-full bg-[#1F4235] transition-all duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {!running && processed > 0 && (
        <div className="p-3 rounded-xl bg-[#F7F8F6] border border-gray-200 text-sm text-[#1A241E]">
          Durchlauf beendet: <strong>{savedCount}</strong> Zutaten-Bildchen gespeichert, <strong>{skippedCount}</strong>{' '}
          übersprungen.
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {!running ? (
          <>
            <button
              onClick={startBatch}
              disabled={missingIngredients.length === 0}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-[#1F4235] text-white font-bold text-sm disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {missingIngredients.length === 0
                ? 'Alle Zutaten haben bereits ein Bildchen'
                : `Für ${missingIngredients.length} Zutaten laden`}
            </button>
            {existingIconKeys.size > 0 && (
              <button
                onClick={async () => {
                  await offlineDb.ingredientIcons.clear();
                  onProgress();
                }}
                className="px-4 py-3 rounded-xl border border-gray-300 text-gray-700 font-medium text-sm hover:bg-gray-50"
              >
                Vorhandene zurücksetzen ({existingIconKeys.size})
              </button>
            )}
          </>
        ) : (
          <button
            onClick={() => {
              stopRef.current = true;
              setStopping(true);
              abortRef.current?.abort();
            }}
            disabled={stopping}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-red-700 text-white font-bold text-sm disabled:opacity-60"
          >
            <Square className="w-4 h-4" /> {stopping ? 'Wird gestoppt…' : 'Stoppen'}
          </button>
        )}
      </div>
    </div>
  );
}
