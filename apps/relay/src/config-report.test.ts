import { describe, expect, it } from 'vitest';
import { buildId, ENV_NAMES, envReport } from './config-report';

describe('GET /config 的環境變數白名單', () => {
  it('只列白名單：其他環境變數（可能是機密）一律不出現；沒設或空字串是 null', () => {
    const report = envReport({
      TRUST_PROXY: '1',
      ESCROW: '',
      DATABASE_PASSWORD: 'hunter2',
      RENDER_API_KEY: 'rnd_secret',
    });
    expect(Object.keys(report).sort()).toEqual([...ENV_NAMES].sort());
    expect(report['TRUST_PROXY']).toBe('1');
    expect(report['ESCROW']).toBeNull();
    expect(report['GAME']).toBeNull();
    expect(JSON.stringify(report)).not.toContain('hunter2');
    expect(JSON.stringify(report)).not.toContain('rnd_secret');
  });

  it('部署 commit：只收長得像 commit 的字串；Render 的優先；亂填的不會被原樣吐出', () => {
    expect(buildId({ RENDER_GIT_COMMIT: 'E96947D00AB' })).toBe('e96947d00ab');
    expect(buildId({ GIT_COMMIT: 'abcdef1' })).toBe('abcdef1');
    expect(buildId({ RENDER_GIT_COMMIT: '<script>alert(1)</script>' })).toBeNull();
    expect(buildId({ RENDER_GIT_COMMIT: 'secret-token-value' })).toBeNull();
    expect(buildId({})).toBeNull();
  });
});
