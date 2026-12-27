import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeneratedTextbookChunk,
  TextbookChunkingService,
  buildChunkDeduplicationKey,
  buildEmbeddingInput,
  computeContentHash,
  computeEmbeddingCacheKey,
  estimateTokenCount,
  validateTextbookChunks,
} from '../src/services/rag/chunking.service';

test('Token Estimator: counts subwords and punctuation rather than raw character length', () => {
  const shortText = 'Water boils at 100 degrees Celsius.';
  const tokens = estimateTokenCount(shortText);
  assert.ok(tokens > 4 && tokens < shortText.length, `Expected realistic token count, got ${tokens}`);
  assert.equal(estimateTokenCount('   \n\n  '), 0);
});

test('Short topic: remains intact as a single chunk without merging with adjacent topics', () => {
  const rawText = `
Chapter 1: Matter and Its States

1. Solids
Solids have a definite shape and a fixed volume because their particles are packed very tightly together.
Books, stones, and wooden blocks keep their shape when moved from one container to another.

2. Liquids
Liquids flow easily and take the shape of the container they are poured into, while keeping a constant volume.
Water, milk, and cooking oil are everyday examples of liquids.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-short-topics',
    className: 'Class 5',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Matter and Its States',
        topics: [
          { id: 'top-solids', title: 'Solids' },
          { id: 'top-liquids', title: 'Liquids' },
        ],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  assert.equal(res.chunks.length, 2);
  assert.equal(res.chunks[0].topicTitle, 'Solids');
  assert.equal(res.chunks[0].topicId, 'top-solids');
  assert.equal(res.chunks[1].topicTitle, 'Liquids');
  assert.equal(res.chunks[1].topicId, 'top-liquids');
  assert.ok(res.chunks[0].content.includes('Solids have a definite shape'));
  assert.ok(!res.chunks[0].content.includes('Liquids flow easily'));
});

test('Long topic: splits at sentence boundaries with overlap and stays within target bounds', () => {
  const sentences: string[] = [];
  for (let i = 1; i <= 55; i++) {
    sentences.push(
      `Sentence ${i} explains how chlorophyll molecules inside leaf chloroplasts absorb sunlight energy to convert water and carbon dioxide into glucose.`
    );
  }

  const rawText = `
Chapter 1: Plant Nutrition

1. Mechanism of Photosynthesis
${sentences.join(' ')}
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-long-topic',
    className: 'Class 6',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Plant Nutrition',
        topics: [{ id: 'top-photo', title: 'Mechanism of Photosynthesis' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  assert.ok(res.chunks.length >= 2, `Expected multiple chunks for long passage, got ${res.chunks.length}`);
  for (const chunk of res.chunks) {
    assert.ok(chunk.tokenCount <= 620, `Chunk exceeded target ceiling: ${chunk.tokenCount}`);
    // Every chunk ends on sentence punctuation (no mid-sentence cuts)
    assert.match(chunk.content.trim(), /[.!?]$/);
  }
  // Verify overlap between chunk 0 and chunk 1
  const tailSentence = res.chunks[0].content.match(/Sentence \d+[^.]+\./g)?.slice(-1)[0];
  assert.ok(tailSentence, 'Expected trailing sentence in first chunk');
  assert.ok(res.chunks[1].content.includes(tailSentence), 'Expected overlapping trailing sentence in second chunk');
});

test('Definition and example preservation: keeps term definition and example in the same chunk', () => {
  const rawText = `
Chapter 2: Force and Motion

1. Types of Friction
Friction is defined as a contact force that opposes the relative motion between two surfaces in touch.
For example, a rolling football slows down and eventually stops on grass because of friction.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-def-ex',
    className: 'Class 6',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-2',
        number: 2,
        title: 'Force and Motion',
        topics: [{ id: 'top-fric', title: 'Types of Friction' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  assert.equal(res.chunks.length, 1);
  assert.equal(res.chunks[0].chunkType, 'definition');
  assert.ok(res.chunks[0].content.includes('Friction is defined as'));
  assert.ok(res.chunks[0].content.includes('For example, a rolling football'));
});

test('Table preservation: keeps headers and rows intact inside a table chunk', () => {
  const rawText = `
Chapter 3: Nutrition in Animals

1. Digestive Juices
Table 3.1: Digestive Enzymes
| Organ | Digestive Juice | Target Nutrient |
| Mouth | Saliva | Starch |
| Stomach | Gastric Juice | Proteins |
| Small Intestine | Bile and Lipase | Fats |
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-table',
    className: 'Class 7',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-3',
        number: 3,
        title: 'Nutrition in Animals',
        topics: [{ id: 'top-enz', title: 'Digestive Juices' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  const tableChunk = res.chunks.find((c) => c.chunkType === 'table');
  assert.ok(tableChunk, 'Expected a table chunk');
  assert.ok(tableChunk!.content.includes('Table 3.1: Digestive Enzymes'));
  assert.ok(tableChunk!.content.includes('| Organ | Digestive Juice | Target Nutrient |'));
  assert.ok(tableChunk!.content.includes('| Small Intestine | Bile and Lipase | Fats |'));
});

test('Numbered process preservation: keeps all sequential steps together', () => {
  const rawText = `
Chapter 4: Water Cycle

1. Evaporation and Condensation
Steps of the water cycle:
1. Solar heat warms rivers and oceans, turning liquid water into water vapour.
2. Warm water vapour rises high into the cool atmosphere.
3. Cooling causes water vapour to condense into tiny droplets forming clouds.
4. Heavy droplets fall back to Earth as rain or snow.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-process',
    className: 'Class 4',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-4',
        number: 4,
        title: 'Water Cycle',
        topics: [{ id: 'top-evap', title: 'Evaporation and Condensation' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  const processChunk = res.chunks.find((c) => c.chunkType === 'process');
  assert.ok(processChunk, 'Expected a process chunk');
  for (const stepNum of ['1.', '2.', '3.', '4.']) {
    assert.ok(processChunk!.content.includes(stepNum), `Missing step ${stepNum}`);
  }
});

test('Exercise separation: keeps exercises isolated as exercise chunks separate from prose', () => {
  const rawText = `
Chapter 5: Light and Shadows

1. Transparent and Opaque Objects
Objects that allow light to pass through them completely are called transparent objects. Clear glass and clean air are transparent.

Exercises
1. What makes an object cast a dark shadow?
2. Give two examples of transparent materials.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-exercises',
    className: 'Class 6',
    subject: 'Science',
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-5',
        number: 5,
        title: 'Light and Shadows',
        topics: [{ id: 'top-light', title: 'Transparent and Opaque Objects' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true);
  assert.equal(res.chunks.length, 2);
  assert.notEqual(res.chunks[0].chunkType, 'exercise');
  assert.equal(res.chunks[1].chunkType, 'exercise');
  assert.ok(res.chunks[1].content.includes('What makes an object cast a dark shadow?'));
  assert.ok(!res.chunks[0].content.includes('What makes an object cast a dark shadow?'));
});

test('Chapter boundary preservation & reliable page metadata with [PAGE n] markers', () => {
  const rawText = `
--- [PAGE 1] ---
Science Explorer • Class 4
Page 1
Copyright © 2026 Educational Press
1. Roots and Stems
Roots anchor the plant in soil and absorb water and minerals for growth.

--- [PAGE 2] ---
Science Explorer • Class 4
Page 2
Chapter 1: Plants Around Us
1. Roots and Stems
Taproots have one main thick root with smaller side roots, whereas fibrous roots form a bushy cluster.

--- [PAGE 3] ---
Science Explorer • Class 4
Page 3
Chapter 2: Animal Habitats
1. Desert Animals
Camels store fat in their humps and conserve water to survive in hot deserts.
`.trim();

  // Include explicit chapter heading on page 1 so both chapters are demarcated
  const markedRaw = rawText.replace('1. Roots and Stems\nRoots anchor', 'Chapter 1: Plants Around Us\n1. Roots and Stems\nRoots anchor');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-marked',
    className: 'Class 4',
    subject: 'Science',
    pageCount: 3,
    extractedRawText: markedRaw,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Plants Around Us',
        topics: [{ id: 'top-roots', title: 'Roots and Stems' }],
      },
      {
        id: 'ch-2',
        number: 2,
        title: 'Animal Habitats',
        topics: [{ id: 'top-desert', title: 'Desert Animals' }],
      },
    ],
  });

  assert.equal(res.hasReliablePageMarkers, true);
  assert.equal(res.validation.isValid, true);
  assert.equal(res.chunks.length, 2);

  assert.equal(res.chunks[0].chapterId, 'ch-1');
  assert.equal(res.chunks[0].chapterNumber, 1);
  assert.equal(res.chunks[0].startPage, 1);
  assert.equal(res.chunks[0].endPage, 2);
  assert.ok(!res.chunks[0].content.includes('Camels store fat'));
  assert.ok(!res.chunks[0].content.includes('Copyright'));
  assert.ok(!res.chunks[0].content.includes('Science Explorer • Class 4'));

  assert.equal(res.chunks[1].chapterId, 'ch-2');
  assert.equal(res.chunks[1].chapterNumber, 2);
  assert.equal(res.chunks[1].startPage, 3);
  assert.equal(res.chunks[1].endPage, 3);
});

test('Page metadata remains null when extractedRawText lacks physical page markers', () => {
  const rawText = `
Chapter 1: Air Around Us

1. Composition of Air
Air is a mixture of nitrogen, oxygen, carbon dioxide, water vapour, and dust particles.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-unmarked',
    className: 'Class 6',
    subject: 'Science',
    pageCount: 12,
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Air Around Us',
        topics: [{ id: 'top-air', title: 'Composition of Air' }],
      },
    ],
  });

  assert.equal(res.hasReliablePageMarkers, false);
  assert.equal(res.validation.isValid, true);
  assert.equal(res.chunks.length, 1);
  assert.equal(res.chunks[0].startPage, null);
  assert.equal(res.chunks[0].endPage, null);
});

test('Deduplication safety: deduplicates only same chapter/topic/type and preserves across contexts', () => {
  const sharedExplanation =
    'Photosynthesis converts solar energy into chemical energy inside green leaves using water and carbon dioxide.';

  const makeChunk = (
    overrides: Partial<GeneratedTextbookChunk> & Pick<GeneratedTextbookChunk, 'chunkIndex'>
  ): GeneratedTextbookChunk => ({
    textbookId: 'tb-dedup',
    chapterId: 'ch-1',
    topicId: 'top-1',
    chapterNumber: 1,
    chapterTitle: 'Plant Life',
    topicTitle: 'Food Making',
    chunkType: 'prose',
    startPage: null,
    endPage: null,
    content: sharedExplanation,
    contentHash: computeContentHash(sharedExplanation),
    tokenCount: estimateTokenCount(sharedExplanation),
    ...overrides,
  });

  const baseInput = {
    id: 'tb-dedup',
    className: 'Class 5',
    subject: 'Science',
    extractedRawText: sharedExplanation,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Plant Life',
        topics: [
          { id: 'top-1', title: 'Food Making' },
          { id: 'top-2', title: 'Leaf Revision' },
        ],
      },
      {
        id: 'ch-2',
        number: 2,
        title: 'Ecosystems',
        topics: [{ id: 'top-3', title: 'Producers' }],
      },
    ],
  };

  // 1. Identical content in the same chapter, topic, and chunkType -> flagged as duplicate (and deduplicated in chunkTextbook)
  const sameContextDup = validateTextbookChunks(
    [makeChunk({ chunkIndex: 0 }), makeChunk({ chunkIndex: 1, content: `  ${sharedExplanation}  \n` })],
    baseInput,
    false
  );
  assert.equal(sameContextDup.isValid, false);
  assert.ok(sameContextDup.issues.some((i) => i.code === 'DUPLICATE_CHUNK'));

  // Nullable chapterId/topicId handled consistently
  const nullContextDup = validateTextbookChunks(
    [
      makeChunk({ chunkIndex: 0, chapterId: null, topicId: null }),
      makeChunk({ chunkIndex: 1, chapterId: null, topicId: null }),
    ],
    baseInput,
    false
  );
  assert.equal(nullContextDup.isValid, false);
  assert.ok(nullContextDup.issues.some((i) => i.code === 'DUPLICATE_CHUNK'));

  const sameTopicChunked = TextbookChunkingService.chunkTextbook({
    ...baseInput,
    extractedRawText: `
Chapter 1: Plant Life

1. Food Making
${sharedExplanation}

| Gas | Role |
| CO2 | Input |

1. Food Making
${sharedExplanation}
`.trim(),
  });
  assert.equal(sameTopicChunked.validation.isValid, true);
  assert.equal(
    sameTopicChunked.chunks.filter((c) => c.content.includes(sharedExplanation)).length,
    1,
    'Identical content inside the same chapter, topic, and chunkType should be deduplicated'
  );

  // 2. Identical content in different chapters -> preserved
  const diffChapters = validateTextbookChunks(
    [
      makeChunk({ chunkIndex: 0, chapterId: 'ch-1', topicId: null }),
      makeChunk({
        chunkIndex: 1,
        chapterId: 'ch-2',
        chapterNumber: 2,
        chapterTitle: 'Ecosystems',
        topicId: null,
      }),
    ],
    baseInput,
    false
  );
  assert.equal(diffChapters.isValid, true, 'Identical content across different chapters must be preserved');

  // End-to-end chunkTextbook across different chapters with identical revision block
  const diffChaptersChunked = TextbookChunkingService.chunkTextbook({
    ...baseInput,
    extractedRawText: `
Chapter 1: Plant Life
${sharedExplanation}

Chapter 2: Ecosystems
${sharedExplanation}
`.trim(),
  });
  assert.equal(diffChaptersChunked.validation.isValid, true);
  assert.equal(diffChaptersChunked.chunks.length, 2);
  assert.equal(diffChaptersChunked.chunks[0].contentHash, diffChaptersChunked.chunks[1].contentHash);

  // 3. Identical content in different topics -> preserved
  const diffTopics = validateTextbookChunks(
    [
      makeChunk({ chunkIndex: 0, chapterId: 'ch-1', topicId: 'top-1', topicTitle: 'Food Making' }),
      makeChunk({ chunkIndex: 1, chapterId: 'ch-1', topicId: 'top-2', topicTitle: 'Leaf Revision' }),
    ],
    baseInput,
    false
  );
  assert.equal(diffTopics.isValid, true, 'Identical content across different topics must be preserved');

  // 4. Identical content with different chunk types -> preserved
  const diffTypes = validateTextbookChunks(
    [
      makeChunk({ chunkIndex: 0, chunkType: 'prose' }),
      makeChunk({ chunkIndex: 1, chunkType: 'definition' }),
      makeChunk({ chunkIndex: 2, chunkType: 'exercise' }),
    ],
    baseInput,
    false
  );
  assert.equal(diffTypes.isValid, true, 'Identical content across different chunkTypes must be preserved');

  // Verify dedup key equality/inequality rules and contentHash stability
  const k1 = buildChunkDeduplicationKey(makeChunk({ chunkIndex: 0 }));
  const k2 = buildChunkDeduplicationKey(makeChunk({ chunkIndex: 1, chapterId: 'ch-2' }));
  const k3 = buildChunkDeduplicationKey(makeChunk({ chunkIndex: 2, topicId: 'top-2' }));
  const k4 = buildChunkDeduplicationKey(makeChunk({ chunkIndex: 3, chunkType: 'definition' }));
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
  assert.equal(computeContentHash(sharedExplanation), computeContentHash(`  ${sharedExplanation}  `));

  // Deterministic ordering preserved across repeated runs
  const run1 = TextbookChunkingService.chunkTextbook(diffChaptersChunked.chunks.length ? {
    ...baseInput,
    extractedRawText: `
Chapter 1: Plant Life
${sharedExplanation}

Chapter 2: Ecosystems
${sharedExplanation}
`.trim(),
  } : baseInput);
  const run2 = TextbookChunkingService.chunkTextbook({
    ...baseInput,
    extractedRawText: `
Chapter 1: Plant Life
${sharedExplanation}

Chapter 2: Ecosystems
${sharedExplanation}
`.trim(),
  });
  assert.deepEqual(
    run1.chunks.map((c) => ({ idx: c.chunkIndex, ch: c.chapterId, hash: c.contentHash })),
    run2.chunks.map((c) => ({ idx: c.chunkIndex, ch: c.chapterId, hash: c.contentHash }))
  );

  // Embedding cache key reflects exact prefix + metadata + content
  const embA = buildEmbeddingInput(run1.chunks[0], { className: 'Class 5', subject: 'Science', prefix: 'search_document: ' });
  const embB = buildEmbeddingInput(run1.chunks[0], { className: 'Class 5', subject: 'Science', prefix: 'search_query: ' });
  assert.notEqual(
    computeEmbeddingCacheKey(embA, 'nomic-embed-text'),
    computeEmbeddingCacheKey(embB, 'nomic-embed-text')
  );
});

test('Regression: shorter chapter title ("Numbers") does not shadow later exact chapter ("Fractional Numbers")', () => {
  const rawText = `
--- [PAGE 1] ---
CONTENTS
1. Numbers ... 1
2. Addition ... 3
3. Fractional Numbers ... 5

--- [PAGE 2] ---
Chapter 1: Numbers
1. Place Value
Four-digit numbers have thousands, hundreds, tens, and ones places in the place value chart.

--- [PAGE 4] ---
Chapter 2: Addition
1. Regrouping
Addition with carry regroups ten ones into one ten and ten tens into one hundred.

--- [PAGE 6] ---
Chapter 3: Fractional Numbers
1. Equivalent Fractions
Equivalent fractions represent the same part of a whole even with different numerators and denominators.
`.trim();

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-maths-regression',
    className: 'Class 4',
    subject: 'Mathematics',
    pageCount: 6,
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-1',
        number: 1,
        title: 'Numbers',
        topics: [
          { id: 'top-pv', title: 'Place' },
          { id: 'top-pv-full', title: 'Place Value' },
        ],
      },
      {
        id: 'ch-2',
        number: 2,
        title: 'Addition',
        topics: [{ id: 'top-add', title: 'Regrouping' }],
      },
      {
        id: 'ch-3',
        number: 3,
        title: 'Fractional Numbers',
        topics: [{ id: 'top-frac', title: 'Equivalent Fractions' }],
      },
    ],
  });

  assert.equal(res.validation.isValid, true, `Unexpected validation issues: ${JSON.stringify(res.validation.issues)}`);
  assert.equal(res.chunks.length, 3);
  assert.equal(res.chunks[0].chapterId, 'ch-1');
  assert.equal(res.chunks[0].chapterTitle, 'Numbers');
  assert.equal(res.chunks[0].topicId, 'top-pv-full');
  assert.equal(res.chunks[1].chapterId, 'ch-2');
  assert.equal(res.chunks[2].chapterId, 'ch-3');
  assert.equal(res.chunks[2].chapterNumber, 3);
  assert.equal(res.chunks[2].chapterTitle, 'Fractional Numbers');
  assert.equal(res.chunks[2].topicId, 'top-frac');
});

test('Phase 5B.2: Chapter 6 physical pages 49-64 recovery with TOC dot-leader range and page offset', () => {
  const flowerThemes = [
    'Jasmine blossoms bloom in warm summer mornings and fill gardens with sweet fragrance.',
    'Dahlias open wide during monsoon showers in shades of crimson, pink, and yellow.',
    'Chrysanthemums flower abundantly in crisp winter afternoons across local nurseries.',
    'Honeybees visit marigold petals to gather pollen grains and sweet nectar for their hive.',
    'Florists string fresh lilies and roses using traditional cubit and yard measurements.',
    'Growing flowering plants in school courtyards welcomes butterflies and birds daily.',
  ];
  const waterThemes = [
    'Clean drinking water sustains crops, livestock, forests, and rural households throughout the year.',
    'Sunlight warms lakes and oceans so liquid surface water changes steadily into invisible water vapour.',
    'Rising water vapour cools high in the sky and condenses into tiny droplets forming rain clouds.',
    'When cloud droplets grow heavy they fall gently back to earth as life-giving monsoon rain.',
    'Freshwater streams flow from steep hills into winding rivers, village tanks, and fertile valleys.',
    'Rainwater harvesting pits recharge deep underground wells and prevent summer water scarcity.',
    'Farmers lift groundwater carefully using sprinklers and drip irrigation to reduce evaporation losses.',
    'Wastewater from kitchen washing can safely irrigate backyard vegetable patches and fruit saplings.',
    'Wetland ponds store seasonal floodwater and support frogs, dragonflies, herons, and lotus roots.',
    'Fixing dripping taps at home and school saves hundreds of litres of purified water every month.',
    'Pots covered with clean lids protect stored drinking water from dust particles and household flies.',
    'Boiling and filtering muddy river water removes harmful germs before families drink it safely.',
    'Traditional stepped tanks and check dams slow monsoon runoff across semi-arid farming villages.',
    'Every coastal estuary mixes salty ocean tides with fresh river currents from inland plateaus.',
    'Communities measure household water buckets to track daily cooking, bathing, and cleaning needs.',
    'Protecting local lakes from plastic waste keeps aquatic animals healthy for future generations.',
  ];

  const pages: string[] = [
    '--- [PAGE 5] ---\nCONTENTS\n5. Flowers - Colours .... 33 - 38\n6.Each drop.......39 - 54\n',
  ];
  for (let p = 43; p <= 48; p++) {
    pages.push(
      `--- [PAGE ${p}] ---\n${p === 43 ? '5. FLOWERS - COLOURS\n' : ''}${flowerThemes[p - 43]}`
    );
  }
  for (let p = 49; p <= 64; p++) {
    pages.push(
      `--- [PAGE ${p}] ---\n${p === 49 ? '6. EACH DROP\n' : ''}${waterThemes[p - 49]}`
    );
  }

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-ch6-range',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 64,
    extractedRawText: pages.join('\n\n'),
    chapters: [
      { id: 'ch-5', number: 5, title: 'Flowers - Colours', startPage: 43, endPage: 48, topics: [] },
      { id: 'ch-6', number: 6, title: 'Each drop', startPage: 49, endPage: 64, topics: [] },
    ],
  });

  const ch6Chunks = res.chunks.filter((c) => c.chapterId === 'ch-6');
  assert.ok(ch6Chunks.length >= 1);
  const minPage = Math.min(...ch6Chunks.map((c) => c.startPage ?? 999));
  const maxPage = Math.max(...ch6Chunks.map((c) => c.endPage ?? 0));
  assert.equal(minPage, 49);
  assert.equal(maxPage, 64);
  const joinedCh6 = ch6Chunks.map((c) => c.content).join('\n');
  assert.ok(joinedCh6.includes('monsoon rain'), 'Intermediate pages 49-63 must be present');
  assert.ok(joinedCh6.includes('Boiling and filtering muddy river water'), 'Intermediate pages 49-63 must be present');
});

test('Phase 5B.2: Excludes trailing institutional Constitution appendix & blank NOTE pages, but preserves Civics Constitution lesson', () => {
  const evsWithAppendix = [
    '--- [PAGE 10] ---',
    'Chapter 1: Water Conservation',
    'Rainwater harvesting collects clean rainwater from rooftops into storage tanks for dry months.',
    '--- [PAGE 126] ---',
    'THE CONSTITUTION OF INDIA',
    'PREAMBLE',
    'WE, THE PEOPLE OF INDIA, having solemnly resolved to constitute India into a SOVEREIGN, SOCIALIST, SECULAR, DEMOCRATIC REPUBLIC.',
    '--- [PAGE 127] ---',
    'Fundamental Duties (Article 51A)',
    'It shall be the duty of every citizen of India to abide by the Constitution and respect its ideals and institutions.',
    '--- [PAGE 128] ---',
    'NOTE',
    'Sl.No.    Date    Remarks',
  ].join('\n');

  const evsRes = TextbookChunkingService.chunkTextbook({
    id: 'tb-appendix-excl',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 128,
    extractedRawText: evsWithAppendix,
    chapters: [{ id: 'ch-1', number: 1, title: 'Water Conservation', topics: [] }],
  });
  const evsAll = evsRes.chunks.map((c) => c.content).join('\n');
  assert.ok(evsAll.includes('Rainwater harvesting'));
  assert.ok(!/PREAMBLE|Article 51A|WE, THE PEOPLE OF INDIA/i.test(evsAll), 'Trailing Constitution appendix must be excluded');
  assert.ok(!evsRes.chunks.some((c) => c.startPage === 128), 'Blank trailing NOTE page must be excluded');

  const civicsLesson = [
    '--- [PAGE 20] ---',
    'Chapter 4: Our Constitution and Fundamental Rights',
    'The Constitution of India is the supreme law that guides our democracy and protects citizens.',
    'In this lesson we learn about the Preamble and how Fundamental Duties and Fundamental Rights work together in daily school and civic life.',
    'Respecting public property and protecting the natural environment are important civic responsibilities taught in Social Science.',
  ].join('\n');

  const civicsRes = TextbookChunkingService.chunkTextbook({
    id: 'tb-civics-keep',
    className: 'Class 8',
    subject: 'Social Science',
    pageCount: 20,
    extractedRawText: civicsLesson,
    chapters: [{ id: 'ch-4', number: 4, title: 'Our Constitution and Fundamental Rights', topics: [] }],
  });
  const civicsAll = civicsRes.chunks.map((c) => c.content).join('\n');
  assert.ok(civicsAll.includes('Preamble'), 'Legitimate civics Constitution chapter must be preserved');
  assert.ok(civicsAll.includes('Fundamental Duties'));
});

test('Phase 5B.2: Keeps poem stanzas, compass grids, tree lists, numbered lists, and tables intact without micro-chunks', () => {
  const rawText = [
    '--- [PAGE 45] ---',
    'Chapter 5: Flowers and Directions',
    'Sing and enjoy',
    'Who needs fragrant flowers today',
    'Red roses bloom in the morning sun',
    '|| 1 ||',
    'Jasmine white and marigolds bright',
    'Dance gently in the evening breeze',
    '|| 2 ||',
    '',
    'Teak wood tree',
    'Banyan tree',
    'Neem tree',
    '',
    'Observe the directions around your school carefully:',
    'East    West',
    'North    South',
    'North  East    North  West',
    '',
    'List the uses of water in your home:',
    '1. Drinking clean filtered water every day.',
    '2. Cooking healthy meals for the family.',
    '3. Watering garden plants in the morning.',
    '',
    'Name of the flower | Colour | Fragrance',
    'Jasmine | White | Sweet',
    'Rose | Red | Mild',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-no-microchunks',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 45,
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-5',
        number: 5,
        title: 'Flowers and Directions',
        // Simulate noisy legacy DB topic labels that used to fragment content into micro-chunks
        topics: [
          { id: 't-bad-1', title: 'Who needs fragrant flowers today' },
          { id: 't-bad-2', title: 'East    West' },
          { id: 't-bad-3', title: 'North    South' },
          { id: 't-bad-4', title: 'Teak wood tree' },
        ],
      },
    ],
  });

  assert.ok(res.chunks.length >= 1 && res.chunks.length <= 3, `Expected merged chunks without micro-chunks, got ${res.chunks.length}`);
  assert.equal(res.chunks.some((c) => c.tokenCount < 15), false, 'Must not emit <15-token micro-chunks');
  const full = res.chunks.map((c) => c.content).join('\n');
  assert.ok(full.includes('|| 1 ||') && full.includes('|| 2 ||'));
  assert.ok(full.includes('East West') && full.includes('North South'));
  assert.ok(full.includes('Name of the flower | Colour | Fragrance') && full.includes('Jasmine | White | Sweet'));
});

test('Phase 5B.2: Groups "Fill in the blanks." with numbered questions and does not tag "activity so that..." as exercise', () => {
  const rawText = [
    '--- [PAGE 70] ---',
    'Chapter 7: Healthy Habits',
    '1. Balanced Diet',
    'Teachers organize each classroom',
    'activity so that every child can participate safely and share healthy lunch ideas with classmates.',
    '',
    'Fill in the blanks.',
    '1. We should wash our _______ before eating food.',
    '2. Green leafy vegetables give us _______ and minerals.',
    '3. Drinking clean water prevents water-borne diseases.',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-exercise-fix',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 70,
    extractedRawText: rawText,
    chapters: [
      {
        id: 'ch-7',
        number: 7,
        title: 'Healthy Habits',
        topics: [{ id: 't-diet', title: '1. Balanced Diet' }],
      },
    ],
  });

  const proseChunk = res.chunks.find((c) => c.content.includes('activity so that every child'));
  assert.ok(proseChunk, 'Mid-sentence "activity so that..." prose must exist');
  assert.equal(proseChunk.chunkType, 'prose');

  const exChunk = res.chunks.find((c) => c.content.includes('Fill in the blanks.'));
  assert.ok(exChunk, 'Exercise header must exist');
  assert.equal(exChunk.chunkType, 'exercise');
  assert.ok(exChunk.content.includes('1. We should wash'), 'First fill-in-the-blank must stay with header');
  assert.ok(exChunk.content.includes('2. Green leafy vegetables'), 'Second fill-in-the-blank must stay with header');
});

test('Phase 5B.2: Strips multi-line @KTBS NOT TO BE REPUBLISHED watermark without stripping "not to be" prose', () => {
  const rawText = [
    '--- [PAGE 12] ---',
    'Chapter 2: Safety at Home',
    '@KTBS',
    'NOT',
    'TO',
    'BE',
    'REPUBLISHED',
    '1. Fire and Electrical Safety',
    'Children are taught not to be careless when handling hot vessels or electrical switches at home.',
    'Remember not to touch wet plugs with bare hands.',
    '@KTBS',
    'NOT TO BE REPUBLISHED',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-watermark',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 12,
    extractedRawText: rawText,
    chapters: [{ id: 'ch-2', number: 2, title: 'Safety at Home', topics: [] }],
  });

  assert.equal(res.chunks.length, 1);
  const text = res.chunks[0].content;
  assert.ok(!/@KTBS|REPUBLISHED/i.test(text), 'Watermark lines must be stripped');
  assert.ok(text.includes('not to be careless'), 'Prose "not to be" must be preserved');
  assert.ok(text.includes('not to touch wet plugs'), 'Prose "not to" must be preserved');
});

test('Phase 5B.2: Merges cross-page broken sentences and adds intra-topic prose overlap without crossing topic boundaries', () => {
  const rawText = [
    '--- [PAGE 10] ---',
    'Chapter 1: Our River Systems',
    '1. Mountain Streams',
    'Melting snow from high mountain peaks feeds clear cold streams during spring.',
    'These fast streams carry fine pebbles and fertile silt downstream across',
    '--- [PAGE 11] ---',
    'the wide river valleys before joining the calm coastal plains near the sea.',
    '',
    'Farmers along the riverbanks depend on fertile alluvial soil to cultivate rice, wheat, sugarcane, pulses, and vegetables every year.',
    'Seasonal monsoon rains also replenish underground aquifers, village wells, ponds, and small check dams across neighboring agricultural districts.',
    '',
    'Terrace farming on hill slopes slows down muddy runoff water and helps prevent soil erosion during heavy cloudbursts in the mountains.',
    'Clean mountain rivers also support freshwater fish habitats and supply drinking water to highland towns throughout summer and winter.',
    '',
    '2. Delta Regions',
    'As a river slows near the ocean, sediment settles down to form fertile triangular deltas.',
    'Mangrove forests grow along tidal creeks and protect coastal villages during strong cyclones.',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook(
    {
      id: 'tb-overlap-merge',
      className: 'Class 4',
      subject: 'Environmental Studies',
      pageCount: 11,
      extractedRawText: rawText,
      chapters: [
        {
          id: 'ch-1',
          number: 1,
          title: 'Our River Systems',
          topics: [
            { id: 't-1', title: '1. Mountain Streams' },
            { id: 't-2', title: '2. Delta Regions' },
          ],
        },
      ],
    },
    {
      minTokens: 25,
      targetMinTokens: 45,
      targetMaxTokens: 85,
      hardMaxTokens: 110,
      overlapTokens: 25,
    }
  );

  const topic1Chunks = res.chunks.filter((c) => c.topicTitle === '1. Mountain Streams');
  const topic2Chunks = res.chunks.filter((c) => c.topicTitle === '2. Delta Regions');
  assert.ok(topic1Chunks.length >= 2, `Expected topic 1 to split into >=2 prose chunks, got ${topic1Chunks.length}`);
  assert.ok(topic2Chunks.length >= 1);

  const combinedT1 = topic1Chunks.map((c) => c.content).join(' ').replace(/\s+/g, ' ');
  assert.ok(
    combinedT1.includes('downstream across the wide river valleys'),
    'Cross-page broken sentence must merge across page break'
  );

  // Verify intra-topic sentence overlap between chunk 0 and chunk 1 of Topic 1
  assert.ok(
    topic1Chunks[1].content.includes('the wide river valleys') ||
      topic1Chunks[1].content.includes('Melting snow') ||
      topic1Chunks[1].content.includes('alluvial soil'),
    'Flushed prose chunk within same topic should carry sentence boundary overlap'
  );

  // Verify Topic 2 never receives overlap sentences from Topic 1
  assert.ok(
    !topic2Chunks[0].content.includes('agricultural districts') && !topic2Chunks[0].content.includes('sugarcane'),
    'Overlap must never cross topic boundaries'
  );
});

test('Phase 5B.2.2: Preserves repeated headers/phrases, cleans decorative "_", separates teaching blocks from exercises, and rejects malformed topics', () => {
  const rawText = [
    '--- [PAGE 48] ---',
    'Chapter 5: Flowers - Colours',
    '_',
    'Do it yourself',
    'Collect petals and observe their shapes carefully.',
    'Do you know this?',
    'The flower of Rafflesia is the largest flower and has a very',
    'bad smell.',
    '--- [PAGE 49] ---',
    'Chapter 6: Each Drop',
    '_',
    'Sing and enjoy',
    'Water evaporates due to heat of the sun.',
    'Droplets together form rain clouds.',
    '',
    'Answer these questions.',
    '1. What happened to the water in the bag?',
    '2. Fill in the blanks with _______ words.',
    '',
    'Know this',
    'When the rain drops become too cold, they fall on the earth in the form of small pieces of ice. These are hailstones.',
    '',
    'Know this',
    'The water used for washing utensils can be used again for watering plants. This is called re-cycling of water.',
    'Decaying waste forms compost used to',
    'grow plants.',
    '',
    'Things  Square Things Square',
    'A 4______',
    'D 1______',
    '--- [PAGE 50] ---',
    'Do it yourself',
    'Know this',
    'Do you know this?',
    'Sing and enjoy',
    'bad smell.',
    'grow plants.',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-5b22-refinements',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 50,
    extractedRawText: rawText,
    chapters: [
      { id: 'ch-5', number: 5, title: 'Flowers - Colours', topics: [] },
      {
        id: 'ch-6',
        number: 6,
        title: 'Each Drop',
        topics: [{ id: 't-malformed', title: 'Things  Square Things Square' }],
      },
    ],
  });

  const allText = res.chunks.map((c) => c.content).join('\n');
  assert.ok(allText.includes('bad smell.'), 'Mid-sentence ending "bad smell." must be preserved');
  assert.ok(allText.includes('grow plants.'), 'Mid-sentence ending "grow plants." must be preserved');
  assert.ok(allText.includes('Know this'), 'Pedagogical header "Know this" must be preserved');
  assert.ok(allText.includes('Do you know this?'), 'Pedagogical header "Do you know this?" must be preserved');
  assert.ok(allText.includes('Do it yourself'), 'Pedagogical header "Do it yourself" must be preserved');
  assert.ok(allText.includes('Sing and enjoy'), 'Pedagogical header "Sing and enjoy" must be preserved');
  assert.ok(allText.includes('_______'), 'Inline fill-in-the-blank underscores must remain intact');
  assert.equal(
    res.chunks.some((c) => c.content.split('\n').some((line) => line.trim() === '_')),
    false,
    'Standalone decorative "_" lines must be removed'
  );
  assert.equal(
    res.chunks.some((c) => c.topicTitle === 'Things  Square Things Square' || c.topicId === 't-malformed'),
    false,
    'Malformed duplicate-column topic metadata must be rejected'
  );

  const hailChunk = res.chunks.find((c) => c.content.includes('These are hailstones.'));
  assert.ok(hailChunk, 'Hailstones chunk must exist');
  assert.notEqual(hailChunk.chunkType, 'exercise', 'Hailstones teaching explanation must not be tagged exercise');

  const recycleChunk = res.chunks.find((c) => c.content.includes('re-cycling of water'));
  assert.ok(recycleChunk, 'Water recycling chunk must exist');
  assert.notEqual(recycleChunk.chunkType, 'exercise', 'Water recycling explanation must not be tagged exercise');

  const qChunk = res.chunks.find((c) => c.content.includes('1. What happened to the water in the bag?'));
  assert.ok(qChunk, 'Experiment questions chunk must exist');
  assert.equal(qChunk.chunkType, 'exercise', 'Actual experiment questions must remain exercise');
});

test('Phase 5B.2.4: Fixes maze split (#2), Honey bee lead-in (#6), trailing Answer-the-following exercises (#11/#60), and blank food slots (#36)', () => {
  const rawText = [
    '--- [PAGE 14] ---',
    'Chapter 1: The animal kingdom',
    'Fill in the blanks :',
    '• Fish live in ________.',
    'Sathish and Joseph are friends. Sathish has come to',
    'Joseph’s house to meet him. Here is a problem. The dog is',
    'guarding Joseph’s house. Help Sathish to reach Joseph’s',
    'house without being caught by the dog.',
    '--- [PAGE 23] ---',
    'Chapter 2: Honey, sweet honey',
    'Honey bee : Yes, we store nectar in the hive and eat it when we need food. It is the honey.',
    '',
    'Honey bee : True. Do you know that all the honey you eat is not pure? People mix jaggery or sugar syrup.',
    'Fathima : Then how do we find out whether the honey is pure or not?',
    'Honey bee : Do this.',
    'Do it yourself',
    'Take a glass tumbler. Add two drops of honey into water. If it settles down slowly, then it is pure honey.',
    '--- [PAGE 34] ---',
    'Chapter 3: Go around the forest',
    'Know this',
    'The slogan of Appiko Movement was Save forest, Grow forest and Use forest.',
    'Answer the following questions in brief.',
    '1. What is a forest ? Write your opinion.',
    '2. Write 5 uses of forests.',
    '--- [PAGE 72] ---',
    'Chapter 8: Food - Health',
    'Carrot : Classify the food items from your list and write them in the space given below.',
    'Energy giving food items',
    '1. _________________',
    '2. _________________',
    'Food items which help us to grow.',
    '1. _________________',
    '2. _________________',
    'Carrot : These nutrients are: 1) carbohydrates 2) proteins 3) fats 4) mineral salts 5) vitamins.',
    '--- [PAGE 124] ---',
    'Chapter 12: Learn mapping - Know directions',
    'KNOW DIRECTIONS',
    'Anwar drew a map from Gandhi Circle to the taluk office using landmarks and scale.',
    'Answer the following in a sentence each.',
    '1. Which measurement is used on a map to sketch a vast area?',
    '2. How can exact locations be represented on a map?',
  ].join('\n');

  const res = TextbookChunkingService.chunkTextbook({
    id: 'tb-5b24-anomalies',
    className: 'Class 4',
    subject: 'Environmental Studies',
    pageCount: 124,
    extractedRawText: rawText,
    chapters: [
      { id: 'c1', number: 1, title: 'The animal kingdom', topics: [] },
      { id: 'c2', number: 2, title: 'Honey, sweet honey', topics: [] },
      { id: 'c3', number: 3, title: 'Go around the forest', topics: [] },
      { id: 'c8', number: 8, title: 'Food - Health', topics: [] },
      { id: 'c12', number: 12, title: 'Learn mapping - Know directions', topics: [{ id: 't-kd', title: 'KNOW DIRECTIONS' }] },
    ],
  });

  // 1. Maze stays unbroken inside exercise chunk
  const mazeChunk = res.chunks.find((c) => c.content.includes('Help Sathish to reach Joseph'));
  assert.ok(mazeChunk);
  assert.ok(mazeChunk.content.includes('Sathish and Joseph are friends.'), 'Maze sentence must not be split');
  assert.equal(mazeChunk.chunkType, 'exercise');

  // 2. Honey bee adulteration/purity lead-in stays associated with pure-honey test exercise (not tagged definition)
  const honeyTestChunk = res.chunks.find((c) => c.content.includes('Add two drops of honey into water'));
  assert.ok(honeyTestChunk);
  assert.equal(honeyTestChunk.chunkType, 'exercise');
  assert.ok(honeyTestChunk.content.includes('Honey bee : Do this.'), 'Lead-in must stay attached to test activity');
  assert.equal(
    res.chunks.some((c) => c.chapterNumber === 2 && c.chunkType === 'definition'),
    false,
    'Dialogue in Chapter 2 must not be classified as definition'
  );

  // 3. Ch 3 & Ch 12 trailing Answer-the-following questions separated cleanly into exercise chunks
  const ch3Ex = res.chunks.find((c) => c.chapterNumber === 3 && c.content.includes('Answer the following questions in brief.'));
  assert.ok(ch3Ex);
  assert.equal(ch3Ex.chunkType, 'exercise');
  assert.ok(!ch3Ex.content.includes('Appiko Movement'));

  const ch12Ex = res.chunks.find((c) => c.chapterNumber === 12 && c.content.includes('Answer the following in a sentence each.'));
  assert.ok(ch12Ex);
  assert.equal(ch12Ex.chunkType, 'exercise');
  assert.ok(!ch12Ex.content.includes('Gandhi Circle'));

  // 4. Ch 8 numbered blanks food classification must NOT be classified as process
  const foodClassChunk = res.chunks.find((c) => c.chapterNumber === 8 && c.content.includes('Energy giving food items'));
  assert.ok(foodClassChunk);
  assert.notEqual(foodClassChunk.chunkType, 'process', 'Blank food classification slots must not be tagged process');
});
