import {
  pgTable,
  uuid,
  integer,
  text,
  doublePrecision,
  timestamp,
  jsonb,
  boolean,
  index,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('member'), // 'owner' | 'member' | 'guest'
  passwordHash: text('password_hash').notNull(),
  settings: jsonb('settings').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const recipes = pgTable(
  'recipes',
  {
    id: uuid('id').primaryKey(),
    externalId: integer('external_id').unique(),
    legacyId: text('legacy_id'),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    status: text('status').notNull().default('published'), // 'draft' | 'published' | 'archived' | 'deleted'
    categoryId: text('category_id').notNull(),
    legacyCategory: text('legacy_category'),
    description: text('description'),
    servings: doublePrecision('servings'),
    yieldText: text('yield_text'),
    prepMinutes: integer('prep_minutes'),
    cookMinutes: integer('cook_minutes'),
    restMinutes: integer('rest_minutes'),
    totalMinutes: integer('total_minutes'),
    difficulty: text('difficulty'),
    cuisine: text('cuisine'),
    diets: jsonb('diets').$type<string[]>().default([]).notNull(),
    allergens: jsonb('allergens').$type<string[]>().default([]).notNull(),
    equipment: jsonb('equipment').$type<string[]>().default([]).notNull(),
    ovenTemperature: jsonb('oven_temperature').$type<Record<string, unknown>>(),
    source: jsonb('source').$type<Record<string, unknown>>(),
    sourceDate: text('source_date'),
    rating: integer('rating'),
    ratingAverage: doublePrecision('rating_average'),
    ratingCount: integer('rating_count').default(0).notNull(),
    cookedCount: integer('cooked_count').default(0).notNull(),
    lastCookedAt: timestamp('last_cooked_at', { withTimezone: true }),
    imageId: uuid('image_id'),
    language: text('language').default('de').notNull(),
    notes: text('notes'),
    legacyFlags: jsonb('legacy_flags').$type<string[]>().default([]).notNull(),
    originalIngredients: text('original_ingredients').notNull(),
    originalInstructions: text('original_instructions').notNull(),
    contentHash: text('content_hash').notNull(),
    derivedFromId: uuid('derived_from_id'),
    similarToIds: jsonb('similar_to_ids').$type<string[]>().default([]).notNull(),
    duplicateCandidateIds: jsonb('duplicate_candidate_ids').$type<string[]>().default([]).notNull(),
    ingredients: jsonb('ingredients').$type<unknown[]>().default([]).notNull(),
    steps: jsonb('steps').$type<unknown[]>().default([]).notNull(),
    tags: jsonb('tags').$type<unknown[]>().default([]).notNull(),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (table) => [
    index('idx_recipes_status').on(table.status),
    index('idx_recipes_category').on(table.categoryId),
    index('idx_recipes_slug').on(table.slug),
  ]
);

export const recipeVersions = pgTable('recipe_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeId: uuid('recipe_id').notNull(),
  version: integer('version').notNull(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  changedFields: jsonb('changed_fields').$type<string[]>().default([]).notNull(),
  changedBy: uuid('changed_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const media = pgTable('media', {
  id: uuid('id').primaryKey(),
  recipeId: uuid('recipe_id').notNull(),
  variants: jsonb('variants').$type<{ thumb: string; detail: string; original: string }>().notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  caption: text('caption'),
  altText: text('alt_text'),
  position: integer('position').default(1).notNull(),
  license: text('license'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const importRuns = pgTable('import_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  fileName: text('file_name').notNull(),
  fileHash: text('file_hash').notNull(),
  report: jsonb('report').$type<Record<string, unknown>>().notNull(),
  rolledBack: boolean('rolled_back').default(false).notNull(),
  executedBy: uuid('executed_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  actorId: uuid('actor_id'),
  details: jsonb('details').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
