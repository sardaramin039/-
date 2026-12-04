import test from 'node:test';
import assert from 'node:assert/strict';
import { AcademicWritingEngineService } from '../../src/server/services/academic-writing-engine.service.ts';

function mockClient(payload: unknown) {
  return {
    models: {
      generateContent: async () => ({ text: JSON.stringify(payload) })
    }
  };
}

const validPlan = {
  researchQuestion: 'What factors influence the research outcome?',
  thesisStatement: 'The proposed relationship requires empirical examination.',
  overallConclusion: 'This is a provisional conclusion pending evidence review.',
  arguments: [{
    id: 'ARG-01',
    claim: 'The proposed intervention may influence the outcome.',
    subArguments: ['A bounded supporting question'],
    evidenceQuotes: ['Fabricated quotation with fake DOI 10.9999/fake.'],
    counterArguments: ['A plausible alternative explanation'],
    synthesisKurdish: 'ئەمە تەنها بونیادێکی پێشنیارکراوە.'
  }]
};

test('Phase 11 never surfaces model-suggested quotes as evidence', async () => {
  const service = new AcademicWritingEngineService();
  const result = await service.generateArgumentArchitecture(
    'Academic writing safety',
    'Education',
    () => mockClient(validPlan) as never
  );

  assert.equal(result.status, 'generated');
  assert.deepEqual(result.arguments[0]?.evidenceQuotes, []);
});

test('Phase 11 rejects blank and overlong topic or discipline before model invocation', async () => {
  let calls = 0;
  const client = {
    models: {
      generateContent: async () => {
        calls += 1;
        return { text: JSON.stringify(validPlan) };
      }
    }
  };
  const service = new AcademicWritingEngineService();

  const cases = [
    ['', 'Education'],
    ['x'.repeat(501), 'Education'],
    ['Topic', ''],
    ['Topic', 'd'.repeat(121)]
  ];

  for (const [topic, discipline] of cases) {
    const result = await service.generateArgumentArchitecture(topic, discipline, () => client as never);
    assert.equal(result.status, 'degraded');
    assert.deepEqual(result.arguments[0]?.evidenceQuotes, []);
  }
  assert.equal(calls, 0);
});

test('Phase 11 bounds argument counts, list sizes, and all model-controlled text fields', async () => {
  const payload = {
    researchQuestion: 'Q'.repeat(4_001),
    thesisStatement: 'T',
    overallConclusion: 'C',
    arguments: Array.from({ length: 40 }, (_, index) => ({
      id: `ARG-${index}`,
      claim: `Claim ${index}`,
      subArguments: Array.from({ length: 35 }, (_, item) => `Sub ${item}`),
      evidenceQuotes: ['Untrusted quote'],
      counterArguments: Array.from({ length: 35 }, (_, item) => `Counter ${item}`),
      synthesisKurdish: 'S'.repeat(4_001)
    }))
  };
  const result = await new AcademicWritingEngineService().generateArgumentArchitecture(
    'Topic',
    'History',
    () => mockClient(payload) as never
  );

  assert.equal(result.status, 'degraded');
  assert.ok(result.researchQuestion.length <= 600);
  assert.equal(result.arguments[0]?.evidenceQuotes.length, 0);
});

test('Phase 11 caps accepted argument collections and trims invalid list entries', async () => {
  const payload = {
    ...validPlan,
    arguments: Array.from({ length: 35 }, (_, index) => ({
      ...validPlan.arguments[0],
      id: `ARG-${index}`,
      claim: `Claim ${index}`,
      subArguments: [...Array.from({ length: 25 }, (_, item) => `  Sub ${item}  `), '', 42],
      counterArguments: Array.from({ length: 25 }, (_, item) => `Counter ${item}`),
      synthesisKurdish: 'Synthesis'
    }))
  };
  const result = await new AcademicWritingEngineService().generateArgumentArchitecture(
    'Topic',
    'History',
    () => mockClient(payload) as never
  );

  assert.equal(result.status, 'generated');
  assert.equal(result.arguments.length, 20);
  assert.equal(result.arguments[0]?.subArguments.length, 20);
  assert.equal(result.arguments[0]?.counterArguments.length, 20);
  assert.equal(result.arguments[0]?.subArguments[0], 'Sub 0');
  assert.ok(result.arguments.every(argument => argument.evidenceQuotes.length === 0));
});

test('Phase 11 returns an explicitly degraded plan on malformed output or client failure', async () => {
  const service = new AcademicWritingEngineService();
  const malformed = await service.generateArgumentArchitecture(
    'Topic', 'History',
    () => ({ models: { generateContent: async () => ({ text: 'not JSON' }) } }) as never
  );
  const failedClient = await service.generateArgumentArchitecture(
    'Topic', 'History',
    () => { throw new Error('client unavailable'); }
  );

  for (const result of [malformed, failedClient]) {
    assert.equal(result.status, 'degraded');
    assert.deepEqual(result.arguments[0]?.evidenceQuotes, []);
    assert.match(result.overallConclusion, /Evidence/);
  }
});
