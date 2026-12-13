import { useRef, useState } from 'react';
import { Globe, Pause, Play, Square } from 'lucide-react';
import type { Recipe } from '@rezepte/shared';
import { offlineDb, type LocalPhoto } from '../db/offlineDb';
import { optimizeImageFile } from '../utils/imageOptimizer';
import { fetchImageAsBlob, searchWebImagesForDish } from '../utils/imageSearch';
import { buildRecipeImageSearchQuery } from '../utils/ingredientHelper';

interface BatchImageImporterProps {
  recipes: Recipe[];
  existingPhotoRecipeIds: Set<string>;
  onBatchProgress: () => void;
}

export function BatchImageImporter({
  recipes,
  existingPhotoRecipeIds,
  onBatchProgress,
}: BatchImageImporterProps) {
  const missingRecipes = recipes.filter(
    (r) => r.status !== 'deleted' && !existingPhotoRecipeIds.has(r.id)
  );

  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [savedCount, setSavedCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [totalToProcess, setTotalToProcess] = useState(0);
  const [currentTitle, setCurrentTitle] = useState('');
  const stopRequestedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const startBatch = async () => {
    const queue = recipes.filter(
      (r) => r.status !== 'deleted' && !existingPhotoRecipeIds.has(r.id)
    );
    if (queue.length === 0) return;

    stopRequestedRef.current = false;
    setStopping(false);
    setRunning(true);
    setProcessed(0);
    setSavedCount(0);
    setSkippedCount(0);
    setTotalToProcess(queue.length);

    let saved = 0;
    let skipped = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopRequestedRef.current) break;
      const recipe = queue[i];
      setCurrentTitle(recipe.title);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const searchQuery = buildRecipeImageSearchQuery(recipe);
        const results = await searchWebImagesForDish(searchQuery, { signal: controller.signal });
        let stored = false;
        for (const candidate of results) {
          if (stopRequestedRef.current) break;
          try {
            let blob: Blob;
            try {
              blob = await fetchImageAsBlob(candidate.fullUrl || candidate.thumbUrl, controller.signal);
            } catch {
              if (stopRequestedRef.current || !candidate.thumbUrl || candidate.thumbUrl === candidate.fullUrl) continue;
              blob = await fetchImageAsBlob(candidate.thumbUrl, controller.signal);
            }
            const { thumbDataUrl, detailDataUrl } = await optimizeImageFile(blob);
            const photo: LocalPhoto = {
              id: crypto.randomUUID(),
              recipeId: recipe.id,
              thumbDataUrl,
              detailDataUrl,
              sourceOrigin: 'web',
              createdAt: new Date().toISOString(),
              synced: false,
            };
            await offlineDb.photos.put(photo);
            stored = true;
            break;
          } catch {
            if (stopRequestedRef.current) break;
          }
        }
        if (stored) saved++;
        else if (!stopRequestedRef.current) skipped++;
      } catch {
        if (!stopRequestedRef.current) skipped++;
      }

      if (stopRequestedRef.current) break;
      setProcessed(i + 1);
      setSavedCount(saved);
      setSkippedCount(skipped);
      if ((i + 1) % 5 === 0 || i === queue.length - 1) {
        onBatchProgress();
      }

      // Kurze Pause (1 Sek.), um Suchmaschinen-Rate-Limits zu vermeiden
      if (!stopRequestedRef.current && i < queue.length - 1) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 1000);
          controller.signal.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    }

    abortRef.current = null;
    onBatchProgress();
    setRunning(false);
    setStopping(false);
    setCurrentTitle('');
  };

  const stopBatch = () => {
    stopRequestedRef.current = true;
    setStopping(true);
    abortRef.current?.abort();
  };

  const pct = totalToProcess > 0 ? Math.round((processed / totalToProcess) * 100) : 0;

  return (
    <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="p-3 rounded-xl bg-[#EEF3F0] text-[#1F4235]">
          <Globe className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#1A241E]">Beispielbilder automatisch aus dem Netz laden</h2>
          <p className="text-sm text-gray-600">
            Es fehlen noch bei <strong>{missingRecipes.length}</strong> Rezepten Fotos. Alle geladenen Bilder werden
            auf max. 1024 px verkleinert, lokal gespeichert und als <strong>„Beispiel“</strong> markiert. Bereits
            vorhandene Fotos werden übersprungen (du kannst jederzeit stoppen und später fortsetzen).
          </p>
        </div>
      </div>

      {running && (
        <div className="p-3.5 rounded-xl bg-[#EEF3F0] border border-[#DCE4DF] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#1F4235]">
            <span className="truncate pr-2">
              {processed} / {totalToProcess} ({pct}%) – {currentTitle}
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
          Durchlauf beendet: <strong>{savedCount}</strong> Bilder gespeichert, <strong>{skippedCount}</strong>{' '}
          übersprungen.
        </div>
      )}

      <div className="flex gap-3">
        {!running ? (
          <button
            onClick={startBatch}
            disabled={missingRecipes.length === 0}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-[#1F4235] text-white font-bold text-sm disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            {missingRecipes.length === 0
              ? 'Alle Rezepte haben bereits ein Foto'
              : `Für ${missingRecipes.length} Rezepte Bilder laden`}
          </button>
        ) : (
          <button
            onClick={stopBatch}
            disabled={stopping}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-red-700 text-white font-bold text-sm disabled:opacity-60"
          >
            <Square className="w-4 h-4" /> {stopping ? 'Wird gestoppt…' : 'Stoppen (Fortschritt bleibt erhalten)'}
          </button>
        )}
      </div>

      <p className="text-xs text-gray-500">
        Hinweis: Um Rate-Limits zu vermeiden, wird ca. 1 Rezept pro Sekunde geladen (~15 Min. für 800 Rezepte). Bei
        fremden Bildern bitte Bildrechte beachten; eigene Fotos kannst du jederzeit darüber aufnehmen.
      </p>
    </div>
  );
}
