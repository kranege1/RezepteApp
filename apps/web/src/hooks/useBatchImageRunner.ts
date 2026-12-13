import { useRef, useState } from 'react';
import type { Recipe } from '@rezepte/shared';
import { offlineDb, type LocalPhoto } from '../db/offlineDb';
import { optimizeImageFile } from '../utils/imageOptimizer';
import { fetchImageAsBlob, searchWebImagesForDish } from '../utils/imageSearch';
import { buildRecipeImageSearchQuery } from '../utils/ingredientHelper';
import { pushPhotoToCloud } from '../utils/cloudSync';

export interface BatchImageState {
  running: boolean;
  stopping: boolean;
  processed: number;
  savedCount: number;
  skippedCount: number;
  totalToProcess: number;
  currentTitle: string;
  lastPreviewUrl?: string;
  lastPreviewTitle?: string;
}

export function useBatchImageRunner(onBatchProgress: () => void) {
  const [state, setState] = useState<BatchImageState>({
    running: false,
    stopping: false,
    processed: 0,
    savedCount: 0,
    skippedCount: 0,
    totalToProcess: 0,
    currentTitle: '',
  });

  const stopRequestedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const startBatch = async (recipes: Recipe[], existingPhotoRecipeIds: Set<string>) => {
    const queue = recipes.filter((r) => r.status !== 'deleted' && !existingPhotoRecipeIds.has(r.id));
    if (queue.length === 0) return;

    stopRequestedRef.current = false;
    setState({
      running: true,
      stopping: false,
      processed: 0,
      savedCount: 0,
      skippedCount: 0,
      totalToProcess: queue.length,
      currentTitle: '',
    });

    let saved = 0;
    let skipped = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopRequestedRef.current) break;
      const recipe = queue[i];
      setState((prev) => ({ ...prev, currentTitle: recipe.title }));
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
            pushPhotoToCloud(photo);
            setState((prev) => ({ ...prev, lastPreviewUrl: thumbDataUrl, lastPreviewTitle: recipe.title }));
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
      setState((prev) => ({
        ...prev,
        processed: i + 1,
        savedCount: saved,
        skippedCount: skipped,
      }));
      if ((i + 1) % 5 === 0 || i === queue.length - 1) {
        onBatchProgress();
      }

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
    setState((prev) => ({
      ...prev,
      running: false,
      stopping: false,
      currentTitle: '',
    }));
  };

  const stopBatch = () => {
    stopRequestedRef.current = true;
    setState((prev) => ({ ...prev, stopping: true }));
    abortRef.current?.abort();
  };

  return { batchState: state, startBatch, stopBatch };
}
