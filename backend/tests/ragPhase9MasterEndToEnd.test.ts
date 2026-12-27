import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ENV } from '../src/config/env';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { RagContextAssemblyService } from '../src/services/rag/ragContextAssembly.service';
import { prisma } from '../src/config/prisma';

const MATHS_TEXTBOOK_ID = 'cmwwaq89n0001ovn3goxjvspb';

describe('Phase 9A Controlled Admin RAG Evaluation & Website Readiness', () => {
  before(() => {
    PilotAccessControlService.resetConfig();
    PilotAccessControlService.setEmergencyKillSwitch(false);
  });

  after(() => {
    PilotAccessControlService.setEmergencyKillSwitch(false);
    PilotAccessControlService.resetConfig();
  });

  it('1. Global Safeguard: ENV.ragEnabled remains strictly false', () => {
    assert.equal(ENV.ragEnabled, false);
  });

  it('2. Access Control: Rejects unauthenticated requests even with isEvaluationSession=true', async () => {
    const decision = await PilotAccessControlService.checkAccessAsync({
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: MATHS_TEXTBOOK_ID,
      isEvaluationSession: true,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, 'RAG_GLOBAL_DISABLED');
  });

  it('3. Access Control: Rejects student requests even with isEvaluationSession=true', async () => {
    const decision = await PilotAccessControlService.checkAccessAsync({
      user: { userId: 'stu-meera', role: 'student', usernameOrEmail: 'meera4', classId: 'cls-4' },
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: MATHS_TEXTBOOK_ID,
      isEvaluationSession: true,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, 'RAG_GLOBAL_DISABLED');
  });

  it('4. Access Control: Rejects admin requests without isEvaluationSession=true when RAG_ENABLED=false', async () => {
    const decision = await PilotAccessControlService.checkAccessAsync({
      user: { userId: 'admin-1', role: 'admin', usernameOrEmail: 'ananya.rao@varchlearn.edu' },
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: MATHS_TEXTBOOK_ID,
      isEvaluationSession: false,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, 'RAG_GLOBAL_DISABLED');
  });

  it('5. Kill-Switch Precedence: Emergency kill-switch blocks even verified admin evaluation sessions', async () => {
    PilotAccessControlService.setEmergencyKillSwitch(true);
    try {
      const decision = await PilotAccessControlService.checkAccessAsync({
        user: { userId: 'admin-1', role: 'admin', usernameOrEmail: 'ananya.rao@varchlearn.edu' },
        className: 'Class 4',
        subject: 'Mathematics',
        textbookId: MATHS_TEXTBOOK_ID,
        isEvaluationSession: true,
      });
      assert.equal(decision.allowed, false);
      assert.equal(decision.reason, 'EMERGENCY_KILL_SWITCH_ACTIVE');
    } finally {
      PilotAccessControlService.setEmergencyKillSwitch(false);
    }
  });

  it('6. Controlled Evaluation: Authorizes verified admin evaluation session when kill-switch is inactive', async () => {
    const decision = await PilotAccessControlService.checkAccessAsync({
      user: { userId: 'admin-1', role: 'admin', usernameOrEmail: 'ananya.rao@varchlearn.edu' },
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: MATHS_TEXTBOOK_ID,
      isEvaluationSession: true,
    });
    assert.equal(decision.allowed, true);
    assert.equal(decision.reason, 'ALLOWED');
  });

  it('7. Live Corpus Retrieval: Class 4 Mathematics Chapter 9 retrieves real pgvector chunks with metadata', async () => {
    const assembled = await RagContextAssemblyService.assemble({
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: MATHS_TEXTBOOK_ID,
      chapter: 'Chapter 9: Fractional Numbers',
      topic: 'Equivalent Fractions',
      studentQuestion: 'How do we find equivalent fractions for 2/3?',
      topK: 5,
    });

    assert.equal(assembled.qualityGate.isSufficient, true);
    assert.ok(assembled.sourceReferences.length > 0);
    assert.equal(assembled.sourceReferences[0].chapterNumber, 9);
    assert.ok(assembled.diagnostics.retrievalTimeMs >= 0);

    const tb = await prisma.textbook.findUnique({
      where: { id: MATHS_TEXTBOOK_ID },
      select: { id: true, className: true, subject: true },
    });
    assert.ok(tb);
    assert.equal(tb.className, 'Class 4');
    assert.equal(tb.subject, 'Mathematics');
  });
});
