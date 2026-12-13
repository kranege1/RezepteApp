import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { analyzeImport, type ImportDryRunReport, type Recipe } from '@rezepte/shared';
import { offlineDb } from '../db/offlineDb';
import { fetchCloudStatus, pushRecipesBatchToCloud } from '../utils/cloudSync';

interface ImportWizardProps {
  existingRecipes: Recipe[];
  onImportDone: () => void;
}

export function ImportWizard({ existingRecipes, onImportDone }: ImportWizardProps) {
  const [report, setReport] = useState<ImportDryRunReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const dryRun = analyzeImport(buf, file.name, existingRecipes);
      setReport(dryRun);
    } catch (err) {
      setStatusMsg(`Fehler beim Prüfen der Datei: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!report) return;
    setBusy(true);
    try {
      const toWrite: Recipe[] = [];
      for (const row of report.rows) {
        if (!row.recipe) continue;
        if (row.diffAction === 'unchanged') continue;
        if (row.diffAction === 'updated' && row.existingRecipeId) {
          const existing = existingRecipes.find((r) => r.id === row.existingRecipeId);
          toWrite.push({
            ...row.recipe,
            id: row.existingRecipeId,
            version: (existing?.version ?? 1) + 1,
          });
        } else {
          toWrite.push(row.recipe);
        }
      }
      await offlineDb.recipes.bulkPut(toWrite);
      const cloud = await fetchCloudStatus();
      if (cloud.cloudEnabled && cloud.pinValid && toWrite.length > 0) {
        setStatusMsg(`Speichere ${toWrite.length} Rezepte in der Cloud-Datenbank…`);
        await pushRecipesBatchToCloud(toWrite, report.fileName, report.fileHash, (done, total) => {
          setStatusMsg(`Cloud-Sync: ${done} / ${total} Rezepte…`);
        });
      }
      setStatusMsg(
        `Import abgeschlossen: ${report.newCount} neu, ${report.updatedCount} aktualisiert, ${report.unchangedCount} unverändert.`
      );
      setReport(null);
      onImportDone();
    } catch (err) {
      setStatusMsg(`Import abgebrochen (keine Teiländerung): ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#DCE4DF] p-5 space-y-5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="p-3 rounded-xl bg-[#EEF3F0] text-[#1F4235]">
          <FileSpreadsheet className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#1A241E]">RezeptFormular.xlsx importieren / nachimportieren</h2>
          <p className="text-sm text-gray-600">
            Erstimport oder spätere neuere Excel-Version hochladen. Bestehende Rezepte werden per Rezeptnummer und
            Inhalts-Hash erkannt; nur Neues oder Geändertes wird übernommen.
          </p>
        </div>
      </div>

      <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#B7C9BF] rounded-2xl p-6 cursor-pointer hover:bg-[#F7F8F6] transition">
        <Upload className="w-7 h-7 text-[#2F5D50] mb-2" />
        <span className="font-semibold text-[#1F4235]">XLSX-Datei auswählen (Dry-Run Probelauf)</span>
        <span className="text-xs text-gray-500 mt-1">Vor deiner Bestätigung wird nichts gespeichert.</span>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
      </label>

      {busy && <p className="text-sm text-[#2F5D50] font-medium">Analysiere Datensätze…</p>}

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-[#EEF3F0] text-[#1F4235] text-sm font-medium flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {report && (
        <div className="space-y-4 border-t border-gray-200 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base">Prüfbericht (Dry-Run): {report.fileName}</h3>
            <span className="text-xs font-mono text-gray-500">Hash: {report.fileHash}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-[#F7F8F6] border border-gray-200">
              <div className="text-xs text-gray-500">Gelesen</div>
              <div className="text-xl font-bold">{report.totalRows}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-xs text-emerald-800">Vollständig</div>
              <div className="text-xl font-bold text-emerald-900">{report.publishedCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-xs text-amber-800">Entwürfe</div>
              <div className="text-xl font-bold text-amber-900">{report.draftCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-gray-100 border border-gray-200">
              <div className="text-xs text-gray-600">Ausgeschlossen</div>
              <div className="text-xl font-bold text-gray-800">{report.excludedCount}</div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-gray-200 text-sm space-y-1">
            <div className="font-semibold">Abgleich mit aktuellem Bestand:</div>
            <div>
              Neu: <strong>{report.newCount}</strong> • Aktualisiert: <strong>{report.updatedCount}</strong> •
              Unverändert: <strong>{report.unchangedCount}</strong> • Quarantäne:{' '}
              <strong>{report.quarantineCount}</strong>
            </div>
          </div>

          {report.duplicatePairs.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm">
              <div className="flex items-center gap-2 font-semibold text-amber-900 mb-1">
                <AlertTriangle className="w-4 h-4" />
                {report.duplicatePairs.length} Namensdubletten erkannt (werden beide behalten & verknüpft)
              </div>
              <div className="text-xs text-amber-800 max-h-24 overflow-y-auto">
                {report.duplicatePairs.map((d) => d.title).join(' • ')}
              </div>
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={handleCommit}
              disabled={busy}
              className="flex-1 py-3 px-4 rounded-xl bg-[#1F4235] text-white font-bold hover:bg-[#2A5746]"
            >
              Import jetzt bestätigen & speichern
            </button>
            <button
              onClick={() => setReport(null)}
              className="py-3 px-4 rounded-xl border border-gray-300 text-gray-700 font-medium"
            >
              Abbrechen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
