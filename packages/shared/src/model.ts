import { z } from 'zod';

export const RecipeStatusSchema = z.enum(['draft', 'published', 'archived', 'deleted']);
export type RecipeStatus = z.infer<typeof RecipeStatusSchema>;

export const DifficultySchema = z.enum(['einfach', 'mittel', 'anspruchsvoll']);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const DietSchema = z.enum(['vegetarisch', 'vegan', 'glutenfrei', 'laktosefrei']);
export type Diet = z.infer<typeof DietSchema>;

export const EquipmentSchema = z.enum([
  'Ofen',
  'Herd',
  'Dampfgarer',
  'Grill',
  'Pfanne',
  'Küchenmaschine',
  'Thermomix',
  'Fritteuse',
  'Schnellkochtopf',
]);
export type Equipment = z.infer<typeof EquipmentSchema>;

export const OvenModeSchema = z.enum(['Ober-/Unterhitze', 'Umluft', 'Gas', 'Grill']);
export type OvenMode = z.infer<typeof OvenModeSchema>;

export const OvenTemperatureSchema = z.object({
  celsius: z.number().int().positive().optional(),
  gasLevel: z.number().int().positive().optional(),
  mode: OvenModeSchema.optional(),
  raw: z.string().optional(),
});
export type OvenTemperature = z.infer<typeof OvenTemperatureSchema>;

export const CanonicalUnitSchema = z.enum([
  'g',
  'dag',
  'kg',
  'ml',
  'l',
  'EL',
  'TL',
  'Tasse',
  'Packung',
  'Prise',
  'Stück',
  'Würfel',
  'Becher',
  'Dose',
]);
export type CanonicalUnit = z.infer<typeof CanonicalUnitSchema>;

export const IngredientSchema = z.object({
  id: z.string().uuid(),
  recipeId: z.string().uuid(),
  position: z.number().int().nonnegative(),
  group: z.string().optional(),
  quantity: z.number().optional(),
  unit: z.string().optional(),
  displayQuantity: z.string().optional(),
  name: z.string().min(1),
  note: z.string().optional(),
  optional: z.boolean().default(false),
  isEnriched: z.boolean().optional(),
  normalizedName: z.string().optional(),
});
export type Ingredient = z.infer<typeof IngredientSchema>;

export const StepSchema = z.object({
  id: z.string().uuid(),
  recipeId: z.string().uuid(),
  position: z.number().int().nonnegative(),
  text: z.string().min(1),
  durationSeconds: z.number().int().positive().optional(),
  durationSuggestionSeconds: z.number().int().positive().optional(),
  temperature: OvenTemperatureSchema.optional(),
  equipment: z.array(EquipmentSchema).default([]),
  timerPresetId: z.string().uuid().optional(),
  imageId: z.string().uuid().optional(),
});
export type Step = z.infer<typeof StepSchema>;

export const SourceTypeSchema = z.enum(['person', 'book', 'magazine', 'website', 'tv', 'own']);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const SourceSchema = z.object({
  id: z.string().uuid(),
  type: SourceTypeSchema,
  name: z.string().min(1),
  author: z.string().optional(),
  url: z.string().url().optional(),
  accessedAt: z.string().optional(),
  licenseNote: z.string().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const TagKindSchema = z.enum([
  'frei',
  'originalkategorie',
  'person',
  'anlass',
  'diaet',
  'geraet',
  'quelle',
]);
export type TagKind = z.infer<typeof TagKindSchema>;

export const TagSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  kind: TagKindSchema,
  rawCode: z.string().optional(),
  confirmed: z.boolean().default(true),
});
export type Tag = z.infer<typeof TagSchema>;

export const CategorySchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  name: z.string().min(1),
  slug: z.string().min(1),
});
export type Category = z.infer<typeof CategorySchema>;

export const MediaSchema = z.object({
  id: z.string().uuid(),
  recipeId: z.string().uuid(),
  variants: z.object({
    thumb: z.string(),
    detail: z.string(),
    original: z.string(),
  }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  caption: z.string().optional(),
  altText: z.string().optional(),
  position: z.number().int().positive(),
  createdAt: z.string(),
  license: z.string().optional(),
});
export type Media = z.infer<typeof MediaSchema>;

export const RecipeSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().positive().optional(),
  legacyId: z.string().optional(),
  slug: z.string().min(1),
  title: z.string().min(1).max(200),
  subtitle: z.string().max(200).optional(),
  status: RecipeStatusSchema,
  categoryId: z.string(),
  legacyCategory: z.string().optional(),
  description: z.string().max(1000).optional(),
  servings: z.number().positive().max(100).optional(),
  yieldText: z.string().optional(),
  prepMinutes: z.number().int().nonnegative().optional(),
  cookMinutes: z.number().int().nonnegative().optional(),
  restMinutes: z.number().int().nonnegative().optional(),
  totalMinutes: z.number().int().nonnegative().optional(),
  difficulty: DifficultySchema.optional(),
  cuisine: z.string().optional(),
  diets: z.array(DietSchema).default([]),
  allergens: z.array(z.string()).default([]),
  equipment: z.array(EquipmentSchema).default([]),
  ovenTemperature: OvenTemperatureSchema.optional(),
  sourceId: z.string().uuid().optional(),
  sourceDate: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  ratingAverage: z.number().min(1).max(5).optional(),
  ratingCount: z.number().int().nonnegative().default(0),
  cookedCount: z.number().int().nonnegative().default(0),
  lastCookedAt: z.string().optional(),
  imageId: z.string().uuid().optional(),
  language: z.enum(['de', 'en']).default('de'),
  notes: z.string().optional(),
  legacyFlags: z.array(z.string()).default([]),
  originalIngredients: z.string(),
  originalInstructions: z.string(),
  contentHash: z.string().min(1),
  derivedFromId: z.string().uuid().optional(),
  similarToIds: z.array(z.string().uuid()).default([]),
  duplicateCandidateIds: z.array(z.string().uuid()).default([]),
  ingredients: z.array(IngredientSchema).default([]),
  steps: z.array(StepSchema).default([]),
  tags: z.array(TagSchema).default([]),
  source: SourceSchema.optional(),
  version: z.number().int().positive().default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type Recipe = z.infer<typeof RecipeSchema>;

export const TimerStateSchema = z.enum(['running', 'paused', 'finished', 'dismissed']);
export type TimerState = z.infer<typeof TimerStateSchema>;

export const TimerSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1),
  color: z.string().default('#2F5D50'),
  durationSeconds: z.number().int().positive(),
  startedAt: z.string(),
  pausedRemainingSeconds: z.number().int().nonnegative().optional(),
  state: TimerStateSchema,
  recipeId: z.string().uuid().optional(),
  stepId: z.string().uuid().optional(),
});
export type Timer = z.infer<typeof TimerSchema>;

export const PlanMealSchema = z.enum(['frühstück', 'mittag', 'abend', 'snack']);
export type PlanMeal = z.infer<typeof PlanMealSchema>;

export const PlanEntrySchema = z.object({
  id: z.string().uuid(),
  date: z.string(),
  meal: PlanMealSchema,
  recipeId: z.string().uuid().optional(),
  freeText: z.string().optional(),
  servings: z.number().positive(),
  isLeftover: z.boolean().default(false),
});
export type PlanEntry = z.infer<typeof PlanEntrySchema>;

export const ShoppingItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  quantity: z.number().optional(),
  unit: z.string().optional(),
  displayQuantity: z.string().optional(),
  checked: z.boolean().default(false),
  sourceRecipeIds: z.array(z.string().uuid()).default([]),
  aisle: z.string().optional(),
  isPantryStaple: z.boolean().default(false),
});
export type ShoppingItem = z.infer<typeof ShoppingItemSchema>;

export const ExportBundleSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  appName: z.literal('Rezeptbuch'),
  categories: z.array(CategorySchema),
  recipes: z.array(RecipeSchema),
  media: z.array(MediaSchema).default([]),
  planEntries: z.array(PlanEntrySchema).default([]),
  shoppingItems: z.array(ShoppingItemSchema).default([]),
});
export type ExportBundle = z.infer<typeof ExportBundleSchema>;
