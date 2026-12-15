import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, relaySources, withCsp } from './csp';

describe('relaySources', () => {
  it('沒設中繼就沒有額外來源', () => {
    expect(relaySources(undefined)).toEqual([]);
    expect(relaySources('  ')).toEqual([]);
  });

  it('https 中繼同時開 https 與 wss', () => {
    expect(relaySources('https://peerhost-relay.onrender.com')).toEqual([
      'https://peerhost-relay.onrender.com',
      'wss://peerhost-relay.onrender.com',
    ]);
  });

  it('http 中繼（本機）同時開 http 與 ws，保留連接埠與去掉路徑', () => {
    expect(relaySources('http://localhost:8787/x')).toEqual([
      'http://localhost:8787',
      'ws://localhost:8787',
    ]);
  });

  it('不是 http(s) 或不是網址就丟錯，不要悄悄放寬', () => {
    expect(() => relaySources('javascript:alert(1)')).toThrow();
    expect(() => relaySources('not a url')).toThrow();
  });
});

describe('contentSecurityPolicy', () => {
  const policy = contentSecurityPolicy('https://peerhost-relay.onrender.com');
  const directive = (name: string) =>
    policy
      .split('; ')
      .find((part) => part.startsWith(`${name} `))
      ?.split(' ')
      .slice(1) ?? [];

  it('預設全擋；腳本只允許自己，不含 unsafe-inline 與 unsafe-eval', () => {
    expect(directive('default-src')).toEqual(["'none'"]);
    expect(directive('script-src')).toEqual(["'self'"]);
    expect(policy).not.toContain('unsafe-eval');
    expect(directive('script-src')).not.toContain("'unsafe-inline'");
  });

  it('連線只允許自己與設定的中繼', () => {
    expect(directive('connect-src')).toEqual([
      "'self'",
      'https://peerhost-relay.onrender.com',
      'wss://peerhost-relay.onrender.com',
    ]);
  });

  it('不放行外部物件、外部 base 與表單送出', () => {
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'self'"]);
    expect(directive('form-action')).toEqual(["'none'"]);
  });

  it('沒有任何萬用字元來源', () => {
    expect(policy).not.toMatch(/(^|\s)\*(\s|;|$)/);
  });
});

describe('withCsp', () => {
  it('meta 放在 <head> 最前面', () => {
    const html = withCsp(
      '<html><head>\n<meta charset="utf-8" /></head></html>',
      "default-src 'none'",
    );
    const csp = html.indexOf('Content-Security-Policy');
    expect(csp).toBeGreaterThan(-1);
    expect(csp).toBeLessThan(html.indexOf('charset'));
  });
});
