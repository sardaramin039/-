import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  getOrderedModelFallbackChain,
  isInvalidApiKeyError,
  isKeyQuotaOrAuthError,
  isModelFallbackEligibleError,
  isModelOutageOrUnsupportedError,
  isModelTemporarilyUnavailable,
  markModelTemporarilyUnavailable,
  normalizeGeminiModel,
  resetModelOutageCooldowns,
  sanitizeGeminiConfigForModel
} from '../../src/lib/gemini/gemini-model-config.helper.ts';
import { GeminiCoreEngine } from '../../src/lib/gemini/CoreEngine.ts';
import { GeminiAutoEvolutionEngine } from '../../src/server/services/GeminiAutoEvolutionEngine.ts';
import { GeminiKeyRotator } from '../../src/server/services/gemini-key-rotator.ts';

test.beforeEach(() => {
  resetModelOutageCooldowns();
});

test.afterEach(() => {
  resetModelOutageCooldowns();
});

test('normalizeGeminiModel preserves live gemini-3.8-flash instead of blacklisting it', () => {
  assert.equal(normalizeGeminiModel('gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(normalizeGeminiModel('models/gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(normalizeGeminiModel('gemini-1.5-pro'), DEFAULT_GEMINI_PRIMARY_MODEL);
  assert.equal(normalizeGeminiModel('', true), DEFAULT_GEMINI_FALLBACK_MODEL);
});

test('getOrderedModelFallbackChain produces deduplicated priority order for deep and fast modes', () => {
  const deepChain = getOrderedModelFallbackChain('gemini-4-hydrogen', false);
  assert.equal(deepChain[0], 'gemini-4-hydrogen');
  assert.equal(deepChain[1], 'gemini-3.8-flash');
  assert.ok(deepChain.includes('gemini-3.1-flash-lite'));
  assert.ok(deepChain.includes('gemini-3.6-flash'));
  assert.ok(deepChain.includes('gemini-3.5-flash'));
  assert.equal(new Set(deepChain).size, deepChain.length);

  const fastChain = getOrderedModelFallbackChain(undefined, true);
  assert.equal(fastChain[0], 'gemini-3.8-flash');
  assert.equal(fastChain[1], 'gemini-3.1-flash-lite');
  assert.ok(fastChain.includes('gemini-4-hydrogen'));
  assert.equal(new Set(fastChain).size, fastChain.length);
});

test('markModelTemporarilyUnavailable deprioritizes cooled-down models behind healthy ones', () => {
  markModelTemporarilyUnavailable('gemini-4-hydrogen', 30_000);
  assert.equal(isModelTemporarilyUnavailable('gemini-4-hydrogen'), true);
  const chain = getOrderedModelFallbackChain('gemini-4-hydrogen', false);
  assert.equal(chain[0], 'gemini-3.8-flash');
  assert.equal(chain[chain.length - 1], 'gemini-4-hydrogen');

  resetModelOutageCooldowns();
  assert.equal(isModelTemporarilyUnavailable('gemini-4-hydrogen'), false);
  assert.equal(getOrderedModelFallbackChain('gemini-4-hydrogen', false)[0], 'gemini-4-hydrogen');
});

test('isModelFallbackEligibleError distinguishes key 429/400 invalid-key errors from 503/timeout outages', () => {
  const err503 = Object.assign(new Error('This model is currently experiencing high demand.'), { status: 503 });
  const errTimeout = new Error('Gemini gemini-3.8-flash generateContentStream timed out after 16000ms');
  const err429 = new Error('429 RESOURCE_EXHAUSTED');
  const errInvalidKey = Object.assign(new Error('API key not valid. Please pass a valid API key. API_KEY_INVALID'), { status: 400 });

  assert.equal(isModelOutageOrUnsupportedError(err503), true);
  assert.equal(isModelOutageOrUnsupportedError(errTimeout), true);
  assert.equal(isKeyQuotaOrAuthError(err503), false);
  assert.equal(isKeyQuotaOrAuthError(err429), true);
  assert.equal(isInvalidApiKeyError(errInvalidKey), true);
  assert.equal(isKeyQuotaOrAuthError(errInvalidKey), true);
  assert.equal(isModelOutageOrUnsupportedError(err429), false);
  assert.equal(isModelFallbackEligibleError(new Error('Empty stream output')), true);
  assert.equal(isModelFallbackEligibleError(new Error('Unexpected JSON syntax token')), false);
});

test('sanitizeGeminiConfigForModel strips Gemini 4 incompatible sampling params while keeping 3.8 flash params', () => {
  const g4Config = sanitizeGeminiConfigForModel('gemini-4-hydrogen', {
    temperature: 0.3,
    topP: 0.9,
    presencePenalty: 0.3,
    thinkingConfig: { includeThoughts: true, thinkingBudget: 1024 }
  });
  assert.equal(g4Config?.['temperature'], undefined);
  assert.equal(g4Config?.['presencePenalty'], undefined);

  const flashConfig = sanitizeGeminiConfigForModel('gemini-3.8-flash', {
    temperature: 0.35,
    thinkingConfig: { includeThoughts: true, thinkingBudget: 2048 }
  });
  assert.equal(flashConfig?.['temperature'], 0.35);
  assert.deepEqual(flashConfig?.['thinkingConfig'], { includeThoughts: true, thinkingBudget: 2048 });

  const liteConfig = sanitizeGeminiConfigForModel('gemini-3.1-flash-lite', {
    temperature: 0.35,
    presencePenalty: 0.35,
    frequencyPenalty: 0.45,
    thinkingConfig: { includeThoughts: true, thinkingBudget: 16384 }
  });
  assert.equal(liteConfig?.['presencePenalty'], undefined);
  assert.equal(liteConfig?.['frequencyPenalty'], undefined);
  assert.equal(liteConfig?.['temperature'], 0.35);
});

test('GeminiKeyRotator isolates per-model 429 cooldowns without poisoning healthy fallback models', () => {
  const rotator = new GeminiKeyRotator();
  const keys = ['key-1', 'key-2'];
  const t0 = 4_000_000;

  rotator.markKeyCooldown('key-1', { status: 429, message: 'RESOURCE_EXHAUSTED' }, t0, 'gemini-4-hydrogen');
  assert.equal(rotator.isKeyInCooldown('key-1', t0 + 1_000, 'gemini-4-hydrogen'), true);
  assert.equal(rotator.isKeyInCooldown('key-1', t0 + 1_000, 'gemini-3.1-flash-lite'), false);

  assert.equal(rotator.acquireSequentialKey(keys, undefined, t0 + 1_000, 'gemini-4-hydrogen')?.key, 'key-2');
  assert.equal(rotator.acquireSequentialKey(keys, undefined, t0 + 1_000, 'gemini-3.1-flash-lite')?.key, 'key-1');
});

test('GeminiKeyRotator quarantines API_KEY_INVALID permanently while keeping 403 as temporary cooldown', () => {
  const rotator = new GeminiKeyRotator();
  const keys = ['bad-key-1', 'cooldown-403-key', 'healthy-key-3'];
  const t0 = 5_000_000;

  rotator.markKeyCooldown(
    'bad-key-1',
    Object.assign(new Error('API key not valid. Please pass a valid API key. API_KEY_INVALID'), { status: 400 }),
    t0
  );
  rotator.markKeyCooldown('cooldown-403-key', { status: 403, message: 'PERMISSION_DENIED' }, t0);

  assert.equal(rotator.isKeyDisqualified('bad-key-1'), true);
  assert.equal(rotator.isKeyDisqualified('cooldown-403-key'), false);

  // Pass 1 picks healthy key
  assert.equal(rotator.acquireSequentialKey(keys, undefined, t0 + 1_000)?.key, 'healthy-key-3');

  // If healthy-key-3 is excluded, Pass 2 falls back to cooldown-403-key and skips bad-key-1
  const excludeHealthy = new Set<number>([2]);
  assert.equal(rotator.acquireSequentialKey(keys, excludeHealthy, t0 + 1_000)?.key, 'cooldown-403-key');

  const status = rotator.getStatus(keys, t0 + 1_000);
  assert.equal(status.disqualifiedCount, 1);
  assert.equal(status.slots[0].disqualified, true);
  assert.equal(status.slots[1].disqualified, false);
});

test('GeminiCoreEngine.generateStream rotates keys on 429 quota before failing over model', async () => {
  const engine = GeminiCoreEngine.getInstance() as any;
  const origSync = engine.syncLiveKeys;
  const origAcquire = engine.acquireSequentialClient;
  const calls: string[] = [];

  try {
    engine.syncLiveKeys = () => ['test-key-rot-1', 'test-key-rot-2'];
    let callIdx = 0;
    engine.acquireSequentialClient = () => {
      const idx = callIdx++;
      const key = idx === 0 ? 'test-key-rot-1' : 'test-key-rot-2';
      return {
        key,
        index: idx % 2,
        ai: {
          models: {
            generateContentStream: async (params: { model: string }) => {
              calls.push(`${key}:${params.model}`);
              if (key === 'test-key-rot-1') {
                throw Object.assign(new Error('429 Quota Exceeded'), { status: 429 });
              }
              return (async function* () {
                yield {
                  candidates: [{ content: { parts: [{ text: 'دەقی سەرکەوتوو لە کلیلی دووەمەوە.' }] } }]
                };
              })();
            },
            generateContent: async () => {
              throw new Error('Should not hit non-stream fallback');
            }
          }
        }
      };
    };

    const res = await engine.generateStream({
      mode: 'deep_thinking',
      systemInstruction: 'sys',
      prompt: 'prompt'
    });
    assert.deepEqual(calls, ['test-key-rot-1:gemini-4-hydrogen', 'test-key-rot-2:gemini-4-hydrogen']);
    assert.ok(res.includes('دەقی سەرکەوتوو لە کلیلی دووەمەوە'));
  } finally {
    engine.syncLiveKeys = origSync;
    engine.acquireSequentialClient = origAcquire;
  }
});

test('GeminiCoreEngine.generateStream scans past >6 invalid/429 keys and succeeds on 8th healthy key', async () => {
  const engine = GeminiCoreEngine.getInstance() as any;
  const origSync = engine.syncLiveKeys;
  const origAcquire = engine.acquireSequentialClient;
  const rotator = new GeminiKeyRotator();
  const keys = Array.from({ length: 8 }, (_, i) => `pool-key-${i + 1}`);
  const triedKeys: string[] = [];

  try {
    engine.syncLiveKeys = () => keys;
    engine.acquireSequentialClient = (excludeIndices?: ReadonlySet<number>) => {
      const sel = rotator.acquireSequentialKey(keys, excludeIndices)!;
      return {
        key: sel.key,
        index: sel.index,
        ai: {
          models: {
            generateContentStream: async () => {
              triedKeys.push(sel.key);
              if (sel.index === 0 || sel.index === 3) {
                const err = Object.assign(new Error('API key not valid. API_KEY_INVALID'), { status: 400 });
                rotator.markKeyCooldown(sel.key, err);
                throw err;
              }
              if (sel.index < 7) {
                const err = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
                rotator.markKeyCooldown(sel.key, err);
                throw err;
              }
              return (async function* () {
                yield {
                  candidates: [{ content: { parts: [{ text: 'دەقی سەرکەوتوو لە کلیلی هەشتەمەوە.' }] } }]
                };
              })();
            },
            generateContent: async () => {
              throw new Error('Should not hit non-stream fallback');
            }
          }
        }
      };
    };

    const res = await engine.generateStream({
      mode: 'deep_thinking',
      systemInstruction: 'sys',
      prompt: 'prompt'
    });

    assert.equal(triedKeys.length, 8);
    assert.equal(triedKeys[7], 'pool-key-8');
    assert.ok(res.includes('دەقی سەرکەوتوو لە کلیلی هەشتەمەوە'));
  } finally {
    engine.syncLiveKeys = origSync;
    engine.acquireSequentialClient = origAcquire;
  }
});

test('GeminiCoreEngine.generateStream recovers seamlessly across fallback models when 503 or timeout hits primary', async () => {
  const engine = GeminiCoreEngine.getInstance() as any;
  const origSync = engine.syncLiveKeys;
  const origAcquire = engine.acquireSequentialClient;
  const attemptedModels: string[] = [];

  try {
    engine.syncLiveKeys = () => ['test-key-fallback-1'];
    engine.acquireSequentialClient = () => ({
      key: 'test-key-fallback-1',
      index: 0,
      ai: {
        models: {
          generateContentStream: async (params: { model: string }) => {
            attemptedModels.push(params.model);
            if (params.model === 'gemini-4-hydrogen') {
              throw Object.assign(new Error('503 UNAVAILABLE: high demand'), { status: 503 });
            }
            if (params.model === 'gemini-3.8-flash') {
              throw new Error('Gemini gemini-3.8-flash generateContentStream timed out after 16000ms');
            }
            return (async function* () {
              yield {
                candidates: [{ content: { parts: [{ text: 'دەقی ئەکادیمیی سۆرانی لە مۆدێلی جێگرەوە.' }] } }]
              };
            })();
          },
          generateContent: async () => {
            throw new Error('Should not hit non-streaming fallback when stream succeeds on gemini-3.1-flash-lite');
          }
        }
      }
    });

    let streamedOut = '';
    const res = await engine.generateStream(
      {
        mode: 'deep_thinking',
        systemInstruction: 'تۆ سەرنووسەرێکی ئەکادیمیت.',
        prompt: 'پەرەگرافێک بنووسە.'
      },
      {
        onTextChunk: (_delta: string, full: string) => {
          streamedOut = full;
        }
      }
    );

    assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.1-flash-lite']);
    assert.ok(res.includes('دەقی ئەکادیمیی سۆرانی'));
    assert.equal(streamedOut, res);
  } finally {
    engine.syncLiveKeys = origSync;
    engine.acquireSequentialClient = origAcquire;
  }
});

test('GeminiCoreEngine.generateFull preserves meaningful 429 error instead of overwriting with API_KEY_INVALID', async () => {
  const engine = GeminiCoreEngine.getInstance() as any;
  const origSync = engine.syncLiveKeys;
  const origAcquire = engine.acquireSequentialClient;

  try {
    const keys = ['k1-429', 'k2-invalid'];
    engine.syncLiveKeys = () => keys;
    let callIdx = 0;
    engine.acquireSequentialClient = () => {
      const idx = callIdx++ % 2;
      const key = keys[idx];
      return {
        key,
        index: idx,
        ai: {
          models: {
            generateContent: async () => {
              if (key === 'k1-429') {
                throw Object.assign(new Error('429 QUOTA_EXHAUSTED on slot 1'), { status: 429 });
              }
              throw Object.assign(new Error('API key not valid. API_KEY_INVALID'), { status: 400 });
            }
          }
        }
      };
    };

    await assert.rejects(
      () =>
        engine.generateFull({
          mode: 'fast_critic',
          systemInstruction: 'sys',
          prompt: 'prompt'
        }),
      /429 QUOTA_EXHAUSTED/
    );
  } finally {
    engine.syncLiveKeys = origSync;
    engine.acquireSequentialClient = origAcquire;
  }
});

test('GeminiAutoEvolutionEngine.executeSmartGeneration fails over cleanly when primary model returns 503', async () => {
  const evo = new GeminiAutoEvolutionEngine(['test-evo-key-1']) as any;
  const attemptedModels: string[] = [];
  evo.lastModelCheckTime = Date.now();
  evo.latestProModel = 'gemini-4-hydrogen';
  evo.latestFlashModel = 'gemini-3.8-flash';
  evo.getActiveClient = () => ({
    models: {
      generateContent: async (params: { model: string }) => {
        attemptedModels.push(params.model);
        if (params.model === 'gemini-4-hydrogen') {
          throw Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });
        }
        return { text: 'ئەنجامی سەرکەوتوو' };
      }
    }
  });

  const out = await evo.executeSmartGeneration({
    taskType: 'deep_academic_reasoning',
    systemInstruction: 'sys',
    prompt: 'hello'
  });

  assert.equal(out, 'ئەنجامی سەرکەوتوو');
  assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.8-flash']);
});
