import { Globe, Play, Square } from 'lucide-react';
import type { Recipe } from '@rezepte/shared';
import type { BatchImageState } from '../hooks/useBatchImageRunner';

interface BatchImageImporterProps {
  recipes: Recipe[];
  existingPhotoRecipeIds: Set<string>;
  batchState: BatchImageState;
  onStart: () => void;
  onStop: () => void;
}

export function BatchImageImporter({
  recipes,
  existingPhotoRecipeIds,
  batchState,
  onStart,
  onStop,
}: BatchImageImporterProps) {
  const missingCount = recipes.filter(
    (r) => r.status !== 'deleted' && !existingPhotoRecipeIds.has(r.id)
  ).length;

  const { running, stopping, processed, savedCount, skippedCount, totalToProcess, currentTitle, lastPreviewUrl, lastPreviewTitle } =
    batchState;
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
            Es fehlen noch bei <strong>{missingCount}</strong> Rezepten Fotos. Läuft auch im Hintergrund weiter, während
            du in der App blätterst oder kochst (solange der Browser-Tab geöffnet bleibt).
          </p>
        </div>
      </div>

      {running && (
        <div className="p-3.5 rounded-xl bg-[#EEF3F0] border border-[#DCE4DF] flex items-center gap-3">
          {lastPreviewUrl && (
            <img
              src={lastPreviewUrl}
              alt={lastPreviewTitle || 'Aktuelles Beispielbild'}
              title={lastPreviewTitle ? `Zuletzt geladen: ${lastPreviewTitle}` : undefined}
              className="w-11 h-11 rounded-lg object-cover border border-[#DCE4DF] bg-white shrink-0 shadow-xs"
            />
          )}
          <div className="flex-1 min-w-0 space-y-2">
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
            onClick={onStart}
            disabled={missingCount === 0}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-[#1F4235] text-white font-bold text-sm disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            {missingCount === 0
              ? 'Alle Rezepte haben bereits ein Foto'
              : `Für ${missingCount} Rezepte Bilder im Hintergrund laden`}
          </button>
        ) : (
          <button
            onClick={onStop}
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
