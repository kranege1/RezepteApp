import { useEffect, useState } from 'react';
import { Globe, Loader2, Search, Trash2, X } from 'lucide-react';
import type { OnlineCalorieCandidate } from '@rezepte/shared';
import { fetchOnlineCalories, type CalorieEntry } from '../utils/calorieHelper';

interface CalorieLookupModalProps {
  ingKey: string;
  label: string;
  currentEntry: CalorieEntry | null;
  hasOverride: boolean;
  isOnline: boolean;
  onSave: (key: string, entry: CalorieEntry | null) => Promise<void>;
  onClose: () => void;
}

export function CalorieLookupModal({
  ingKey,
  label,
  currentEntry,
  hasOverride,
  isOnline,
  onSave,
  onClose,
}: CalorieLookupModalProps) {
  const [searchQuery, setSearchQuery] = useState(label);
  const [results, setResults] = useState<OnlineCalorieCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kcalInput, setKcalInput] = useState(currentEntry ? String(currentEntry.kcalPer100) : '');
  const [pieceInput, setPieceInput] = useState(
    currentEntry?.gramsPerPiece ? String(currentEntry.gramsPerPiece) : ''
  );
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const runSearch = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || !isOnline) return;
    setLoading(true);
    setError(null);
    try {
      const hits = await fetchOnlineCalories(trimmed);
      setResults(hits);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOnline) {
      void runSearch(label);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingKey]);

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const kcal = Number.parseFloat(kcalInput.replace(',', '.'));
    if (!Number.isFinite(kcal) || kcal < 0) return;
    const piece = pieceInput.trim() ? Number.parseFloat(pieceInput.replace(',', '.')) : undefined;
    setSaving(true);
    try {
      await onSave(ingKey, {
        kcalPer100: Math.round(kcal),
        ...(piece && Number.isFinite(piece) && piece > 0 ? { gramsPerPiece: Math.round(piece * 10) / 10 } : {}),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-base text-[#1A241E]">Kalorien für „{label}“</h3>
            <p className="text-xs text-gray-500">Schlüssel: {ingKey}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 min-h-0"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Online-Suche */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void runSearch(searchQuery);
                  }
                }}
                placeholder="Zutat im Netz suchen…"
                className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-gray-300 text-sm min-h-0"
              />
            </div>
            <button
              type="button"
              disabled={!isOnline || loading || !searchQuery.trim()}
              onClick={() => void runSearch(searchQuery)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2F5D50] text-white text-xs font-semibold hover:bg-[#1F4235] disabled:opacity-50 min-h-0 shrink-0"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              Suchen
            </button>
          </div>

          {!isOnline && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Offline – Online-Suche nicht verfügbar. Du kannst den Wert unten manuell eintragen.
            </p>
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-gray-500 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#2F5D50]" />
              Suche Kalorien & Stückgewicht im Netz…
            </div>
          )}

          {error && <p className="text-xs text-red-600">{error}</p>}

          {!loading && results.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Treffer aus dem Internet (antippen zum Übernehmen):
              </div>
              <div className="divide-y divide-gray-100 border border-[#DCE4DF] rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                {results.map((r) => {
                  const isSelected = selectedCandidateId === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setSelectedCandidateId(r.id);
                        setKcalInput(String(r.kcalPer100));
                        setPieceInput(r.gramsPerPiece ? String(r.gramsPerPiece) : '');
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 min-h-0 transition ${
                        isSelected ? 'bg-[#DCE8E1] ring-1 ring-inset ring-[#2F5D50]' : 'hover:bg-[#EEF3F0]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1A241E] truncate">
                          {isSelected ? '✓ ' : ''}
                          {r.label}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {r.source}
                          {r.unitHint && r.unitHint !== 'pro 100 g/ml' ? ` · ${r.unitHint}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="inline-block px-2 py-0.5 rounded-full bg-[#EEF3F0] text-[#1F4235] text-xs font-bold tabular-nums">
                          {r.kcalPer100} kcal/100g
                        </span>
                        {r.gramsPerPiece && (
                          <div className="text-[10px] text-gray-500 mt-0.5">{r.gramsPerPiece} g/Stk.</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!loading && isOnline && results.length === 0 && !error && (
            <p className="text-xs text-gray-500">
              Keine direkten Online-Treffer für „{searchQuery}“ gefunden — passe den Suchbegriff an oder trage den Wert manuell ein.
            </p>
          )}
        </div>

        {/* Manuelle Eingabe / Feinanpassung */}
        <form onSubmit={handleSaveManual} className="pt-3 border-t border-gray-100 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-gray-700">kcal pro 100 g / ml</span>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={kcalInput}
                onChange={(e) => setKcalInput(e.target.value)}
                placeholder="z. B. 13"
                className="w-full px-3 py-1.5 rounded-xl border border-gray-300 text-sm min-h-0"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-gray-700">g pro Stück (optional)</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={pieceInput}
                onChange={(e) => setPieceInput(e.target.value)}
                placeholder="z. B. 60"
                className="w-full px-3 py-1.5 rounded-xl border border-gray-300 text-sm min-h-0"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            {hasOverride ? (
              <button
                type="button"
                onClick={async () => {
                  await onSave(ingKey, null);
                  onClose();
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 min-h-0"
              >
                <Trash2 className="w-3.5 h-3.5" /> Zurücksetzen
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 min-h-0"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={saving || !kcalInput.trim()}
                className="px-4 py-1.5 rounded-xl bg-[#1F4235] text-white text-xs font-semibold hover:bg-[#2A5746] disabled:opacity-50 min-h-0"
              >
                {saving ? 'Speichere…' : 'Speichern'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
