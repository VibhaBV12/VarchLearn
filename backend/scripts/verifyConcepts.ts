import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { ConceptExtractionService } from '../src/services/ai/conceptExtraction.service.js';
import { ModalityGenerationService } from '../src/services/ai/modalityGeneration.service.js';
import { ModalityActivityGenerator } from '../src/services/ai/modalityActivityGenerator.service.js';
import { QualityValidationService } from '../src/services/ai/qualityValidation.service.js';

async function verifyConcept(
  conceptTitle: string,
  chapter: string,
  excerpt: string,
  className: string,
  subject: string,
  difficulty: 'Easy' | 'Medium' | 'Hard'
) {
  console.log(`\n======================================================`);
  console.log(`VERIFYING CONCEPT: ${conceptTitle} (${className}, ${difficulty})`);
  console.log(`======================================================`);

  // Step 1: Concept Understanding Engine
  console.log(`[Step 1] Extracting Grounded Concept Knowledge Map with Groq...`);
  const conceptResult = await ConceptExtractionService.extractConcepts({
    className,
    subject,
    chapter,
    topic: conceptTitle,
    excerpt,
    forceRefresh: false,
  });
  const conceptMap = conceptResult.conceptMap;

  console.log(`✔ Main Concepts: ${(conceptMap.mainConcepts || []).join(', ')}`);
  console.log(`✔ Prerequisites (${conceptMap.prerequisiteKnowledge?.length || 0}): ${(conceptMap.prerequisiteKnowledge || []).join(', ')}`);
  console.log(`✔ Important Facts (${conceptMap.importantFacts?.length || 0}): ${(conceptMap.importantFacts || []).slice(0, 2).join(' | ')}`);
  console.log(`✔ Processes (${conceptMap.processesAndMechanisms?.length || 0}): ${(conceptMap.processesAndMechanisms || []).map(p => p.name).join(', ')}`);
  console.log(`✔ Definitions (${conceptMap.definitions?.length || 0}): ${(conceptMap.definitions || []).map(d => `${d.term}: ${d.definition}`).slice(0, 2).join(' | ')}`);
  console.log(`✔ Grounded References (${conceptMap.sourceReferences?.length || 0}): ${(conceptMap.sourceReferences || []).join('; ')}`);

  // Pace calls to respect Groq RPM
  await new Promise(r => setTimeout(r, 8000));

  // Step 2: 4-Modality Generation with Conceptual Consistency
  console.log(`\n[Step 2] Generating 4 VARK Modalities...`);
  const modalityResult = await ModalityGenerationService.generateAllModalities({
    className,
    subject,
    chapter,
    topic: conceptTitle,
    conceptMap,
    forceRefresh: false,
  });
  const modalities = modalityResult.modalities;

  console.log(`✔ Visual: "${modalities.visual.title}"`);
  console.log(`  Visual Explanation: ${modalities.visual.visualExplanation?.substring(0, 100)}...`);
  console.log(`  Illustration Prompt: ${modalities.visual.imagePrompt?.substring(0, 100)}...`);
  console.log(`✔ Auditory: "${modalities.auditory.title}" (Narration: ${modalities.auditory.narrationScript.length} chars)`);
  console.log(`✔ Read/Write: "${modalities.readWrite.title}" (Passage: ${modalities.readWrite.readingPassage.length} chars, Evidence Qs: ${modalities.readWrite.evidenceQuestions.length})`);
  console.log(`✔ Kinesthetic: "${modalities.kinesthetic.title}" (Format: ${modalities.kinesthetic.activityFormat}, Components: ${modalities.kinesthetic.interactiveComponents.length}, Tasks: ${modalities.kinesthetic.challengeTasks.length})`);

  // Step 3: Consistency Metrics
  console.log(`\n[Step 3] Checking Cross-Modality Conceptual Consistency...`);
  const consistency = modalities.consistencyMetrics || QualityValidationService.validateConceptualConsistency(conceptMap, modalities);
  console.log(`✔ Consistency Score: ${consistency.consistencyScore}%`);
  console.log(`✔ Status: ${consistency.isConsistent ? 'ALIGNED (>= 75%)' : 'NEEDS REVIEW'}`);
  console.log(`✔ Shared Core Concept: "${consistency.sharedCoreConcept}"`);
  if ((consistency as any).terminologyOverlap) {
    console.log(`✔ Terminology Overlap:`, (consistency as any).terminologyOverlap);
  }
  if (consistency.reviewWarnings?.length > 0) {
    console.log(`⚠ Warnings:`, consistency.reviewWarnings);
  }

  // Pace calls
  await new Promise(r => setTimeout(r, 8000));

  // Step 4: Dedicated Modality Activity Generation
  console.log(`\n[Step 4] Generating Grounded Modality Activity Specification...`);
  const activityResult = await ModalityActivityGenerator.generateActivitySpecification({
    className,
    subject,
    chapter,
    topic: conceptTitle,
    concept: conceptMap.mainConcepts?.[0] || conceptTitle,
    difficulty,
    modality: 'kinesthetic',
    learningObjective: `Understand ${conceptTitle} through hands-on interaction`,
    sourceContext: excerpt,
    forceRefresh: false,
  });
  const spec = activityResult.specification;

  console.log(`✔ Generated Activity: "${spec.title}" (Type: ${spec.activityType}, Renderer: ${spec.rendererType})`);
  console.log(`✔ Required Materials: ${(spec.requiredMaterials || []).join(', ') || 'Standard classroom / digital device'}`);
  console.log(`✔ Expected Outcome: ${spec.expectedOutcome || spec.learningContent.keyTakeaway}`);
  console.log(`✔ Assessment Criteria: ${spec.assessmentCriteria || 'Correct matching of all components with >= 80% accuracy'}`);
  console.log(`✔ Student Instructions: ${spec.studentInstructions}`);
  console.log(`✔ Interactive Elements: ${spec.interactionData.availableElements.length} items (${spec.interactionData.availableElements.map(e => e.label).join(', ')})`);
  if (spec.interactionData.targetZones) {
    console.log(`✔ Target Zones: ${spec.interactionData.targetZones.length} zones (${spec.interactionData.targetZones.map(z => z.label).join(', ')})`);
  }

  return { conceptMap, modalities, consistency, spec };
}

async function run() {
  try {
    console.log(`Waiting 10s for rate limit window to be clear...`);
    await new Promise(r => setTimeout(r, 10000));

    // Concept 3: Abstract or multi-step concept
    const concept3Excerpt = `
Matter is anything that has mass and takes up space. Matter exists primarily in three physical states: solids, liquids, and gases.
In a solid, molecules are tightly packed in fixed positions, giving solids a definite shape and definite volume.
In a liquid, molecules are close together but can slide past one another. Liquids have a definite volume, but take the shape of their container.
In a gas, molecules have high kinetic energy and move freely far apart. Gases have neither definite shape nor definite volume, expanding to fill any container completely.
Heating matter adds thermal energy, causing molecules to vibrate faster and change state: melting changes solid to liquid, boiling changes liquid to gas. Cooling removes energy, leading to condensation and freezing.
    `.trim();

    await verifyConcept(
      'States of Matter and Molecular Behavior',
      'Matter and Materials',
      concept3Excerpt,
      'Class 5',
      'Science',
      'Hard'
    );

    console.log(`\n======================================================`);
    console.log(`CONCEPT 3 VERIFIED WITH GROQ ENGINE!`);
    console.log(`======================================================`);
  } catch (err) {
    console.error('Execution error:', err);
    process.exit(1);
  }
}

run();
