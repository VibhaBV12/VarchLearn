import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ActivityConsistencyValidator,
  validateSvgLayout,
} from '../src/services/ai/activityConsistencyValidator.service';
import { SemanticDiagramBuilderService } from '../src/services/ai/semanticDiagramBuilder.service';
import { VisualDiagramGeneratorService } from '../src/services/ai/visualDiagramGenerator.service';
import { kinestheticActivitySchema } from '../src/services/ai/generationSchemas';

describe('Unified VARK Activity & Diagram Consistency Suite', () => {
  it('rejects particles_liquid on non-matter planting-depth comparison questions', () => {
    const res = ActivityConsistencyValidator.validateActivityForQuestion({
      topic: 'Planting Depth and Growth',
      subject: 'Science',
      prompt: 'You plant two seeds: one deep, one shallow. Which plant will likely grow taller after a month?',
      activity: {
        kind: 'simulation_slider',
        title: 'How Planting Depth Affects Growth',
        instruction: 'Slide to change depth.',
        simulationSlider: {
          variableLabel: 'Planting Depth',
          unit: 'cm',
          min: 0,
          max: 10,
          initial: 4,
          states: [
            { maxVal: 3, label: 'Shallow', visualKind: 'particles_solid', description: 'Close to top' },
            { maxVal: 10, label: 'Deep', visualKind: 'particles_liquid', description: 'Far down' },
          ],
        },
      },
    });
    assert.equal(res.isValid, false);
    assert.ok(res.errors.some((e) => /particle simulation cannot be used/i.test(e)));
    assert.ok(res.errors.some((e) => /comparison_sim/i.test(e)));
  });

  it('rejects plant_label hijack on planting-depth comparison questions', () => {
    const res = ActivityConsistencyValidator.validateActivityForQuestion({
      topic: 'Plant Growth',
      subject: 'EVS',
      prompt: 'You plant two seeds: one deep, one shallow. Which plant will likely grow taller after a month?',
      activity: {
        kind: 'math_lab',
        title: 'Label Plant Parts',
        instruction: 'Drag labels onto plant.',
        mathLab: { labType: 'plant_label' },
      },
    });
    assert.equal(res.isValid, false);
    assert.ok(res.errors.some((e) => /plant_label/i.test(e)));
  });

  it('allows particles_* strictly on States of Matter / particle topics', () => {
    const res = ActivityConsistencyValidator.validateActivityForQuestion({
      topic: 'States of Matter: Solid, Liquid, and Gas',
      subject: 'Science',
      prompt: 'What happens when ice melts into water and evaporates into steam?',
      activity: {
        kind: 'simulation_slider',
        title: 'Heating Explorer',
        instruction: 'Slide temperature to observe states of matter.',
        simulationSlider: {
          variableLabel: 'Temperature',
          unit: '°C',
          min: -10,
          max: 120,
          initial: 20,
          states: [
            { maxVal: 0, label: 'Solid', visualKind: 'particles_solid', description: 'Tightly packed.' },
            { maxVal: 99, label: 'Liquid', visualKind: 'particles_liquid', description: 'Flows freely.' },
            { maxVal: 120, label: 'Gas', visualKind: 'particles_gas', description: 'Widely spread.' },
          ],
        },
      },
    });
    assert.equal(res.isValid, true);
  });

  it('accepts valid comparison_sim for generic physics ramps (Class 6, zero plant hardcoding)', () => {
    const spec = {
      kind: 'comparison_sim' as const,
      title: 'Compare Ramp Angles',
      instruction: 'Adjust both ramps and predict which ball rolls faster.',
      hideMcqOptions: true,
      comparisonSim: {
        variableLabel: 'Ramp Angle',
        unit: '°',
        min: 5,
        max: 60,
        outcomeLabel: 'Speed',
        outcomeUnit: 'm/s',
        visualScene: 'ramp_speed' as const,
        entityA: { id: 'A' as const, label: 'Ramp A (Gentle)', initialValue: 15 },
        entityB: { id: 'B' as const, label: 'Ramp B (Steep)', initialValue: 45 },
        outcomeCurve: { optimalValue: 60, maxOutcome: 12, minOutcome: 2, spread: 32 },
        question: 'Which ramp produces a faster ball speed?',
        correctEntityId: 'B' as const,
        explanation: 'Steeper ramps increase the gravitational component along the slope.',
      },
    };
    assert.equal(kinestheticActivitySchema.safeParse(spec).success, true);
    const check = ActivityConsistencyValidator.validateActivityForQuestion({
      topic: 'Force and Motion',
      subject: 'Physics',
      prompt: 'Compare two ramps: one gentle, one steep. Which ramp will move the ball faster?',
      activity: spec,
    });
    assert.equal(check.isValid, true);
  });

  it('enforces drag_drop_diagram showPartLabels=false, 1:1 count, and hideMcqOptions=true', () => {
    const validSpec = {
      kind: 'drag_drop_diagram' as const,
      title: 'Label Plant Parts',
      instruction: 'Drag each label to its matching spot and click Check Placement.',
      hideMcqOptions: true,
      dragDropDiagram: {
        diagram: {
          archetype: 'layered_cross_section' as const,
          sceneTheme: 'plant_soil' as const,
          parts: [
            { id: 'flower', label: 'Flower', zone: 'above' as const },
            { id: 'roots', label: 'Roots', zone: 'below' as const },
          ],
          showPartLabels: false,
        },
        labels: [
          { id: 'l1', text: 'Flower' },
          { id: 'l2', text: 'Roots' },
        ],
        targets: [
          { id: 't1', partId: 'flower', expectedLabelId: 'l1' },
          { id: 't2', partId: 'roots', expectedLabelId: 'l2' },
        ],
        hideMcqOptions: true as const,
      },
    };
    assert.equal(kinestheticActivitySchema.safeParse(validSpec).success, true);
    assert.equal(
      ActivityConsistencyValidator.validateActivityForQuestion({
        topic: 'Parts of a Plant',
        subject: 'EVS',
        prompt: 'Drag the labels onto the plant parts.',
        activity: validSpec,
      }).isValid,
      true
    );

    const leaked = structuredClone(validSpec);
    leaked.dragDropDiagram.diagram.showPartLabels = true;
    assert.equal(kinestheticActivitySchema.safeParse(leaked).success, false);
  });

  it('renders plant_soil anomaly ("roots above soil") faithfully above soil line with zero overlap', () => {
    const spec = SemanticDiagramBuilderService.detectFromQuestion(
      'The diagram shows roots growing above the soil. True or False?',
      null,
      ['True', 'False']
    );
    assert.ok(spec);
    assert.equal(spec.anomaly?.placement, 'above_boundary');
    const svg = SemanticDiagramBuilderService.buildSvg(spec);
    assert.equal(validateSvgLayout(svg).isValid, true);
    // Ensure root stroke path lies ABOVE soil line (y=198), NOT drawn below soil at y=290
    assert.ok(!svg.includes('290'), 'Anomaly roots should not be drawn deep below soil line');
    assert.ok(svg.includes('stroke="#B45309"'), 'Anomaly roots should render above soil surface');
    // Polarity validation rejects non-anomaly spec for this prompt
    const badCheck = ActivityConsistencyValidator.validateActivityForQuestion({
      topic: 'Roots',
      prompt: 'The diagram shows roots growing above the soil.',
      activity: { kind: 'drag_fill', title: 'Test', instruction: 'Test', dragFill: { sentenceBefore: '', sentenceAfter: '', answer: 'False', pool: ['True', 'False', 'Maybe'] } },
      diagramSpec: { ...spec, anomaly: undefined },
    });
    assert.equal(badCheck.isValid, false);
  });

  it('renders callout_identify with neutral A/B/C/D badges and zero leaked part names', () => {
    const spec = SemanticDiagramBuilderService.detectFromQuestion(
      'Which part of this diagram shows the root system?',
      null,
      ['A', 'B', 'C', 'D']
    );
    assert.ok(spec);
    assert.equal(spec.archetype, 'callout_identify');
    assert.equal(spec.showPartLabels, false);
    const svg = SemanticDiagramBuilderService.buildSvg(spec);
    assert.equal(validateSvgLayout(svg).isValid, true);
    assert.ok(!/\b(Flower|Leaves|Stem|Root System)\b/.test(svg), 'Callout identify SVG must not leak part names');
    assert.ok(svg.includes('>D<'), 'Must include neutral badge D for root system below soil');
  });

  it('renders seed_depth comparison diagram cleanly with zero layout errors', () => {
    const spec = SemanticDiagramBuilderService.detectFromQuestion(
      'You plant two seeds: one deep, one shallow. Which plant will likely grow taller?'
    );
    assert.ok(spec);
    assert.equal(spec.sceneTheme, 'seed_depth');
    const svg = SemanticDiagramBuilderService.buildSvg(spec);
    assert.equal(validateSvgLayout(svg).isValid, true);
  });

  it('validateSvgLayout catches embedded A. True / B. False, overlapping labels, and clipping', () => {
    const embeddedTf = `<svg viewBox="0 0 560 320"><text x="100" y="100" font-size="14">A. True</text><text x="240" y="100" font-size="14">B. False</text></svg>`;
    assert.equal(validateSvgLayout(embeddedTf).isValid, false);

    const overlapping = `<svg viewBox="0 0 560 320"><text x="100" y="100" font-size="14">Leaves</text><text x="110" y="102" font-size="14">Stem</text></svg>`;
    const ovRes = validateSvgLayout(overlapping);
    assert.equal(ovRes.isValid, false);
    assert.ok(ovRes.errors.some((e) => /overlapping/i.test(e)));

    const clipped = `<svg viewBox="0 0 200 100"><text x="250" y="50" font-size="14">Clipped</text></svg>`;
    assert.equal(validateSvgLayout(clipped).isValid, false);
  });

  it('VisualDiagramGeneratorService deterministically serves semantic diagrams offline', async () => {
    const anomalyRes = await VisualDiagramGeneratorService.generateVisualForQuestion({
      className: 'Class 4',
      subject: 'EVS',
      topic: 'Roots and Soil',
      prompt: 'The diagram shows roots growing above the soil.',
      options: ['True', 'False'],
    });
    assert.equal(anomalyRes.source, 'derived');
    assert.equal(anomalyRes.diagram.kind, 'custom_svg');
    assert.equal(validateSvgLayout(anomalyRes.diagram.svgMarkup || '').isValid, true);

    const calloutRes = await VisualDiagramGeneratorService.generateVisualForQuestion({
      className: 'Class 4',
      subject: 'EVS',
      topic: 'Parts of a Plant',
      prompt: 'Which part of this diagram shows the root system?',
      options: ['A', 'B', 'C', 'D'],
    });
    assert.equal(calloutRes.source, 'derived');
    assert.equal(calloutRes.diagram.kind, 'custom_svg');
    assert.equal(validateSvgLayout(calloutRes.diagram.svgMarkup || '').isValid, true);
  });
});
