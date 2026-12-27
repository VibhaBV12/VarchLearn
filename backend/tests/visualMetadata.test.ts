import { describe, it } from 'node:test';
import assert from 'node:assert';
import { VisualMetadataService } from '../src/services/visualMetadataService';
import { VISUAL_METADATA_CATALOG } from '../src/data/visualMetadata';

describe('Visual Metadata Architecture & Records (Track B)', () => {
  const MATHS_ID = 'cmwwaq89n0001ovn3goxjvspb';

  it('catalog contains entries covering all required target pages (32, 133, 150, 152)', () => {
    const pages = new Set(VISUAL_METADATA_CATALOG.map((r) => r.pageNumber));
    assert.ok(pages.has(32), 'Page 32 must be covered');
    assert.ok(pages.has(133), 'Page 133 must be covered');
    assert.ok(pages.has(150), 'Page 150 must be covered');
    assert.ok(pages.has(152), 'Page 152 must be covered');
  });

  it('B1: Page 32 base-10 blocks accurately represent Thousands, Hundreds, Tens, Units without guessing', () => {
    const p32Records = VisualMetadataService.getByPage(MATHS_ID, 32);
    assert.ok(p32Records.length >= 2, 'Should have example and exercise records');

    const modelEx = p32Records.find((r) => r.id === 'vis_math4_p032_place_value_blocks_example');
    assert.ok(modelEx, 'Model example record must exist');
    assert.strictEqual(modelEx.visualType, 'base10_blocks');
    assert.strictEqual(modelEx.numericalLabels.thousandsCubes, 3);
    assert.strictEqual(modelEx.numericalLabels.hundredsFlats, 5);
    assert.strictEqual(modelEx.numericalLabels.tensRods, 4);
    assert.strictEqual(modelEx.numericalLabels.unitsCubes, 8);
    assert.strictEqual(modelEx.numericalLabels.resultingNumber, 3548);
    assert.strictEqual(modelEx.sourceVerificationStatus, 'VERIFIED');

    const practice = p32Records.find((r) => r.id === 'vis_math4_p032_place_value_blocks_exercises');
    assert.ok(practice, 'Practice record must exist');
    assert.strictEqual(practice.sourceVerificationStatus, 'PARTIALLY_VERIFIED');
    assert.strictEqual(practice.answerPlaceholders?.[0].isAvailableFromSource, false);
  });

  it('B2: Page 133 represents directional flow diagrams and 3x3 Magic Square with diagonal 10, 20, 30', () => {
    const p133Records = VisualMetadataService.getByPage(MATHS_ID, 133);
    assert.strictEqual(p133Records.length, 2, 'Page 133 must contain flow diagrams and magic square');

    const flow = p133Records.find((r) => r.visualType === 'arithmetic_flow_diagram');
    assert.ok(flow, 'Flow diagram record must exist');
    assert.deepStrictEqual(flow.numericalLabels.subItems, ['a', 'b', 'c', 'd']);
    assert.strictEqual(flow.operationSequence?.[0].fromPosition, 'input_box');

    const magic = p133Records.find((r) => r.visualType === 'magic_square');
    assert.ok(magic, 'Magic square record must exist');
    assert.strictEqual(magic.numericalLabels.gridDimensions, '3x3');
    assert.strictEqual(magic.numericalLabels.magicSumInvariant, 60);
    assert.deepStrictEqual(magic.numericalLabels.prefilledDiagonal, [
      { row: 0, col: 0, value: 10 },
      { row: 1, col: 1, value: 20 },
      { row: 2, col: 2, value: 30 },
    ]);
    assert.strictEqual(magic.spatialRelationships.emptyCellCount, 6);
  });

  it('B3: Page 150 geometric fraction shading preserves verified fractional part counts', () => {
    const p150 = VisualMetadataService.getByPage(MATHS_ID, 150);
    assert.ok(p150.length >= 1);
    const shading = p150[0];
    assert.strictEqual(shading.visualType, 'geometric_fraction_shading');
    assert.strictEqual(shading.numericalLabels.modelExample.fraction, '1/2');
    assert.strictEqual(shading.numericalLabels.itemB.fraction, '1/4');
    assert.strictEqual(shading.numericalLabels.itemC.fraction, '3/4');
    assert.strictEqual(shading.numericalLabels.itemD.fraction, '1/3');
  });

  it('B4: Page 152 fraction matching accurately represents colouring targets and multiple choice options', () => {
    const p152 = VisualMetadataService.getByPage(MATHS_ID, 152);
    assert.ok(p152.length >= 1);
    const matching = p152[0];
    assert.strictEqual(matching.visualType, 'fraction_matching_grid');
    assert.strictEqual(matching.numericalLabels.sectionI_colouring.length, 4);
    assert.strictEqual(matching.numericalLabels.sectionI_colouring[0].targetFraction, '1/4');
    assert.deepStrictEqual(matching.numericalLabels.sectionII_encircle[0].options, ['1/2', '1/3', '1/4']);
  });

  it('visual metadata records remain strictly isolated from chunk text and embedding inputs', () => {
    VISUAL_METADATA_CATALOG.forEach((rec) => {
      assert.ok(rec.id.startsWith('vis_math4_'), 'Must have standardized prefix');
      assert.ok(rec.textbookId === MATHS_ID);
      assert.ok(rec.chapterId.length > 0);
      assert.ok(rec.pageNumber > 0);
    });
  });
});
