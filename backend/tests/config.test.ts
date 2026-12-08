import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, resetConfigCacheForTests } from '../src/config.js';

afterEach(() => resetConfigCacheForTests());

describe('environment configuration validation', () => {
  it('defaults proxy trust to false', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    expect(config.TRUST_PROXY).toBe(false);
  });

  it('rejects malformed integer configuration instead of partially parsing it', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', PORT: '8080junk' })).toThrow(/PORT/);
  });

  it('rejects an out-of-range port', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', PORT: '70000' })).toThrow(/PORT/);
  });

  it('rejects a required but disabled local NLP service', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'test',
        ML_NLP_ENABLED: 'false',
        ML_NLP_REQUIRED: 'true',
      }),
    ).toThrow(/ML_NLP_REQUIRED/);
  });

  it('rejects malformed boolean flags', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', TRUST_PROXY: 'sometimes' })).toThrow(/TRUST_PROXY/);
  });
});
