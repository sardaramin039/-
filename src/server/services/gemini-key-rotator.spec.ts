import { describe, expect, it } from 'vitest';
import { GeminiKeyRotator } from './gemini-key-rotator';
import { apiConfigService, collectOrderedEnvKeys } from './api-config.service';

describe('GeminiKeyRotator sequential rotation', () => {
  it('rotates configured keys strictly one-by-one in round-robin order', () => {
    const rotator = new GeminiKeyRotator();
    const keys = ['key-alpha', 'key-beta', 'key-gamma'];

    const picks = [
      rotator.acquireSequentialKey(keys)?.key,
      rotator.acquireSequentialKey(keys)?.key,
      rotator.acquireSequentialKey(keys)?.key,
      rotator.acquireSequentialKey(keys)?.key,
      rotator.acquireSequentialKey(keys)?.key,
      rotator.acquireSequentialKey(keys)?.key
    ];

    expect(picks).toEqual([
      'key-alpha',
      'key-beta',
      'key-gamma',
      'key-alpha',
      'key-beta',
      'key-gamma'
    ]);
  });

  it('skips rate-limited or rejected keys during cooldown and resumes sequentially afterward', () => {
    const rotator = new GeminiKeyRotator();
    const keys = ['key-1', 'key-2', 'key-3'];
    const t0 = 1_000_000;

    expect(rotator.acquireSequentialKey(keys, undefined, t0)?.key).toBe('key-1');
    rotator.markKeyCooldown('key-2', { status: 429, message: 'RESOURCE_EXHAUSTED' }, t0);

    expect(rotator.acquireSequentialKey(keys, undefined, t0 + 5_000)?.key).toBe('key-3');
    expect(rotator.acquireSequentialKey(keys, undefined, t0 + 6_000)?.key).toBe('key-1');
    expect(rotator.acquireSequentialKey(keys, undefined, t0 + 35_000)?.key).toBe('key-2');
  });

  it('falls back cleanly without deadlocking if all keys are in cooldown', () => {
    const rotator = new GeminiKeyRotator();
    const keys = ['key-a', 'key-b'];
    const t0 = 2_000_000;

    rotator.markKeyCooldown('key-a', { status: 429 }, t0);
    rotator.markKeyCooldown('key-b', { status: 403 }, t0);

    expect(rotator.acquireSequentialKey(keys, undefined, t0 + 1_000)?.key).toBe('key-a');
    expect(rotator.acquireSequentialKey(keys, undefined, t0 + 1_000)?.key).toBe('key-b');
  });

  it('rotates keys sequentially one-by-one through apiConfigService.getApiKey() and returns cleanly to slot 1', () => {
    const keys = [
      'AIzaSyTestSequentialKeyOne000001',
      'AIzaSyTestSequentialKeyTwo000002',
      'AIzaSyTestSequentialKeyThr000003'
    ];
    apiConfigService.setApiKeys(keys);
    expect(apiConfigService.getRotationStatus().nextSlot).toBe(1);
    expect(apiConfigService.getApiKey('gemini')).toBe(keys[0]);
    expect(apiConfigService.getRotationStatus().nextSlot).toBe(2);
    expect(apiConfigService.getApiKey('gemini')).toBe(keys[1]);
    expect(apiConfigService.getRotationStatus().nextSlot).toBe(3);
    expect(apiConfigService.getApiKey('gemini')).toBe(keys[2]);
    expect(apiConfigService.getRotationStatus().nextSlot).toBe(1);
    expect(apiConfigService.getApiKey('gemini')).toBe(keys[0]);
    expect(apiConfigService.getRotationStatus().slots.map((s) => s.slot)).toEqual([1, 2, 3]);
  });

  it('orders numbered GEMINI_API_KEY_1..N strictly numerically without lexical sorting bugs', () => {
    const ordered = collectOrderedEnvKeys({
      GEMINI_API_KEY: 'AIzaSyPrimaryKey0000000000000000',
      GEMINI_API_KEY_10: 'AIzaSyNumberedKeyTen000000000010',
      GEMINI_API_KEY_2: 'AIzaSyNumberedKeyTwo000000000002',
      GEMINI_API_KEY_1: 'AIzaSyNumberedKeyOne000000000001',
      GEMINI_API_KEY_11: 'AIzaSyNumberedKeyElv000000000011',
      GEMINI_API_KEY_3: 'AIzaSyNumberedKeyOne000000000001'
    });

    expect(ordered).toEqual([
      'AIzaSyPrimaryKey0000000000000000',
      'AIzaSyNumberedKeyOne000000000001',
      'AIzaSyNumberedKeyTwo000000000002',
      'AIzaSyNumberedKeyTen000000000010',
      'AIzaSyNumberedKeyElv000000000011'
    ]);
  });
});
