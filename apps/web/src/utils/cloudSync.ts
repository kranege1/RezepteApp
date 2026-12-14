import type { Recipe } from '@rezepte/shared';
import { offlineDb, type IngredientIcon, type LocalPhoto } from '../db/offlineDb';

const PIN_STORAGE_KEY = 'rezeptbuch_household_pin';

export function getSavedHouseholdPin(): string {
  return localStorage.getItem(PIN_STORAGE_KEY) || '';
}

export function setSavedHouseholdPin(pin: string) {
  if (pin.trim()) localStorage.setItem(PIN_STORAGE_KEY, pin.trim());
  else localStorage.removeItem(PIN_STORAGE_KEY);
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const pin = getSavedHouseholdPin();
  return {
    ...(pin ? { 'X-Household-Pin': pin } : {}),
    ...extra,
  };
}

export interface CloudStatus {
  cloudEnabled: boolean;
  pinRequired: boolean;
  pinValid: boolean;
  recipeCount?: number;
  photoCount?: number;
  iconCount?: number;
  storageUsedBytes?: number;
  storageLimitBytes?: number;
}

export async function fetchCloudStatus(): Promise<CloudStatus> {
  try {
    const res = await fetch('/api/sync/status', {
      headers: authHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { cloudEnabled: false, pinRequired: false, pinValid: true };
    return (await res.json()) as CloudStatus;
  } catch {
    return { cloudEnabled: false, pinRequired: false, pinValid: true };
  }
}

export async function pullAllFromCloud(
  onProgress?: (label: string) => void
): Promise<{ recipes: number; photos: number; icons: number }> {
  onProgress?.('Lade Rezepte & Icons aus der Cloud…');
  const res = await fetch('/api/sync/pull-recipes', {
    headers: authHeaders(),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Sync-Fehler (${res.status})`);
  const data = (await res.json()) as {
    recipes: Recipe[];
    ingredientIcons: IngredientIcon[];
    settings?: Array<{ key: string; value: unknown }>;
    photoIds: string[];
  };

  if (data.recipes.length > 0) {
    await offlineDb.recipes.bulkPut(data.recipes);
  }
  if (data.ingredientIcons.length > 0) {
    await offlineDb.ingredientIcons.bulkPut(data.ingredientIcons);
  }
  if (data.settings && data.settings.length > 0) {
    await offlineDb.settings.bulkPut(data.settings);
  }

  const localPhotoIds = new Set((await offlineDb.photos.toCollection().primaryKeys()).map(String));
  const missingPhotoIds = data.photoIds.filter((id) => !localPhotoIds.has(id));
  let downloadedPhotos = 0;
  const BATCH_SIZE = 20;
  for (let i = 0; i < missingPhotoIds.length; i += BATCH_SIZE) {
    const batchIds = missingPhotoIds.slice(i, i + BATCH_SIZE);
    onProgress?.(`Lade fehlende Fotos (${Math.min(i + BATCH_SIZE, missingPhotoIds.length)}/${missingPhotoIds.length})…`);
    const pRes = await fetch('/api/sync/pull-photos-batch', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ids: batchIds }),
      signal: AbortSignal.timeout(20000),
    });
    if (!pRes.ok) throw new Error(`Foto-Sync-Fehler (${pRes.status})`);
    const pData = (await pRes.json()) as { photos: LocalPhoto[] };
    if (pData.photos.length > 0) {
      await offlineDb.photos.bulkPut(pData.photos);
      downloadedPhotos += pData.photos.length;
    }
  }

  return {
    recipes: data.recipes.length,
    photos: downloadedPhotos,
    icons: data.ingredientIcons.length,
  };
}

export async function pushRecipeToCloud(recipe: Recipe): Promise<void> {
  if (!navigator.onLine) return;
  try {
    await fetch(`/api/recipes/${encodeURIComponent(recipe.id)}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(recipe),
    });
  } catch {
    // Offline/local fallback
  }
}

export async function pushRecipesBatchToCloud(
  recipes: Recipe[],
  fileName?: string,
  fileHash?: string,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  if (!navigator.onLine || recipes.length === 0) return;
  const CHUNK_SIZE = 20;
  for (let i = 0; i < recipes.length; i += CHUNK_SIZE) {
    const chunk = recipes.slice(i, i + CHUNK_SIZE);
    const isLast = i + CHUNK_SIZE >= recipes.length;
    const res = await fetch('/api/import/commit', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        recipes: chunk,
        ...(isLast && fileName ? { fileName, fileHash } : {}),
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Upload-Fehler bei Paket ${Math.floor(i / CHUNK_SIZE) + 1}: ${res.status} ${text}`);
    }
    onProgress?.(Math.min(recipes.length, i + CHUNK_SIZE), recipes.length);
  }
}

export async function pushPhotoToCloud(photo: LocalPhoto): Promise<void> {
  if (!navigator.onLine) return;
  try {
    await fetch('/api/photos', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(photo),
    });
  } catch {
    // ignore
  }
}

export async function pushIngredientIconToCloud(icon: IngredientIcon): Promise<void> {
  if (!navigator.onLine) return;
  try {
    await fetch('/api/ingredient-icons', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(icon),
    });
  } catch {
    // ignore
  }
}

export async function deleteIngredientIconFromCloud(key: string): Promise<void> {
  if (!navigator.onLine) return;
  try {
    await fetch(`/api/ingredient-icons/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
  } catch {
    // ignore
  }
}

export async function pushSettingToCloud(key: string, value: unknown): Promise<void> {
  if (!navigator.onLine) return;
  try {
    await fetch(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ value }),
    });
  } catch {
    // ignore
  }
}
