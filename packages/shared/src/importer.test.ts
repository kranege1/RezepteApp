import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeImport } from './importer.ts';
import type { Recipe } from './model.ts';

const XLSX_PATH = resolve(import.meta.dirname, '../../../RezeptFormular.xlsx');

describe('URS 3.5 & FR-4 Migration against real RezeptFormular.xlsx', () => {
  it('classifies 804 rows into 782 published, 16 drafts, 6 excluded, and 11 duplicate pairs', () => {
    const buffer = readFileSync(XLSX_PATH);
    const report = analyzeImport(buffer, 'RezeptFormular.xlsx', []);

    assert.equal(report.totalRows, 804);
    assert.equal(report.publishedCount, 782);
    assert.equal(report.draftCount, 16);
    assert.equal(report.excludedCount, 6);
    assert.equal(report.quarantineCount, 0);
    assert.equal(report.newCount, 798);
    assert.equal(report.duplicatePairs.length, 11);

    // Check Baguette Parisienne (Row 5 / externalId 507)
    const baguette = report.rows.find((r) => r.recipe?.externalId === 507)?.recipe;
    assert.ok(baguette, 'Baguette Parisienne (507) should be imported');
    assert.equal(baguette.title, 'Baguette Parisienne');
    assert.equal(baguette.categoryId, 'cat-sub-brot');
    assert.equal(baguette.servings, 3);
    assert.ok(baguette.ingredients.length >= 4);
    assert.ok(baguette.legacyFlags.includes('printExcluded'));
    assert.equal(baguette.rating, undefined);
  });

  it('is idempotent on re-import and detects updated recipes (FR-407)', () => {
    const buffer = readFileSync(XLSX_PATH);
    const first = analyzeImport(buffer, 'RezeptFormular.xlsx', []);
    const existing: Recipe[] = first.rows.filter((r) => r.recipe).map((r) => r.recipe!);

    // Second run with identical file -> 798 unchanged, 0 new, 0 updated
    const second = analyzeImport(buffer, 'RezeptFormular.xlsx', existing);
    assert.equal(second.unchangedCount, 798);
    assert.equal(second.newCount, 0);
    assert.equal(second.updatedCount, 0);

    // Simulate a modified recipe in existing DB -> detected as updated
    const modifiedExisting = existing.map((r) =>
      r.externalId === 507 ? { ...r, contentHash: 'modified-hash' } : r
    );
    const third = analyzeImport(buffer, 'RezeptFormular.xlsx', modifiedExisting);
    assert.equal(third.updatedCount, 1);
    assert.equal(third.unchangedCount, 797);
  });
});
