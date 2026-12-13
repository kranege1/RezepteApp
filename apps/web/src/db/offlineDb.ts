import Dexie, { type Table } from 'dexie';
import type { Recipe, Timer } from '@rezepte/shared';

export interface LocalPhoto {
  id: string;
  recipeId: string;
  thumbDataUrl: string;
  detailDataUrl: string;
  sourceOrigin?: 'camera' | 'web';
  createdAt: string;
  synced: boolean;
}

export interface LocalSetting {
  key: string;
  value: unknown;
}

export interface IngredientIcon {
  key: string;
  label: string;
  dataUrl: string;
  createdAt: string;
}

class RezeptbuchOfflineDb extends Dexie {
  recipes!: Table<Recipe, string>;
  timers!: Table<Timer, string>;
  photos!: Table<LocalPhoto, string>;
  settings!: Table<LocalSetting, string>;
  ingredientIcons!: Table<IngredientIcon, string>;

  constructor() {
    super('rezeptbuch_offline_v1');
    this.version(1).stores({
      recipes: 'id, externalId, slug, title, status, categoryId, updatedAt',
      timers: 'id, state, recipeId, startedAt',
      photos: 'id, recipeId, synced',
    });
    this.version(2).stores({
      recipes: 'id, externalId, slug, title, status, categoryId, updatedAt',
      timers: 'id, state, recipeId, startedAt',
      photos: 'id, recipeId, synced',
      settings: 'key',
    });
    this.version(3).stores({
      recipes: 'id, externalId, slug, title, status, categoryId, updatedAt',
      timers: 'id, state, recipeId, startedAt',
      photos: 'id, recipeId, synced',
      settings: 'key',
      ingredientIcons: 'key',
    });
  }
}

export const offlineDb = new RezeptbuchOfflineDb();
