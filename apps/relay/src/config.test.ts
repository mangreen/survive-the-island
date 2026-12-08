import { spawn, spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { checkOrigin, checkRelayConfig, isLoopbackHost } from './config.ts';
import { startRelay } from './relay.ts';

describe('來源檢查', () => {
  it('合格：https 主機、本機的 http', () => {
    for (const ok of [
      'https://mangreen.github.io',
      'https://game.example:8443',
      'http://localhost:5173',
      'http://127.0.0.1:4173',
    ])
      expect(checkOrigin(ok)).toBeNull();
  });

  it('不合格：萬用字元、非本機 http、有路徑或結尾斜線、不是網址、非 http(s)', () => {
    for (const bad of [
      '*',
      'https://*.example.com',
      'http://game.example',
      'https://game.example/',
      'https://game.example/play',
      'game.example',
      'ftp://game.example',
      'null',
      '',
    ])
      expect(checkOrigin(bad), bad).not.toBeNull();
  });

  it('測試環境放寬（allowInsecure）：只放寬非本機 http，其他規則照舊', () => {
    expect(checkOrigin('http://192.168.1.20:5173')).not.toBeNull(); // 預設還是擋
    expect(checkOrigin('http://192.168.1.20:5173', true)).toBeNull();
    expect(checkOrigin('http://game.example', true)).toBeNull();
    for (const bad of [
      '*',
      'http://*.example.com',
      'http://192.168.1.20:5173/',
      'http://192.168.1.20:5173/play',
      'ftp://192.168.1.20',
      'null',
      '',
    ])
      expect(checkOrigin(bad, true), bad).not.toBeNull();
  });

  it('本機位址判斷', () => {
    for (const h of ['localhost', '127.0.0.1', '127.1.2.3', '::1'])
      expect(isLoopbackHost(h)).toBe(true);
    for (const h of ['0.0.0.0', '::', '192.168.1.5', 'example.com'])
      expect(isLoopbackHost(h)).toBe(false);
  });
});

describe('設定檢查', () => {
  const good = { origins: ['https://game.example'] };

  it('非本機 http 來源：預設被指出來，明確開 allowInsecureOrigins 才通過', async () => {
    const lan = { origins: ['http://192.168.1.20:5173'] };
    expect(checkRelayConfig(lan)).toHaveLength(1);
    expect(checkRelayConfig({ ...lan, allowInsecureOrigins: false })).toHaveLength(1);
    expect(checkRelayConfig({ ...lan, allowInsecureOrigins: true })).toEqual([]);
    await expect(startRelay({ ...lan, port: 0 })).rejects.toThrow('https');
    const relay = await startRelay({ ...lan, port: 0, allowInsecureOrigins: true });
    await relay.close();
  });

  it('預設值與合理的設定沒有問題', () => {
    expect(checkRelayConfig(good)).toEqual([]);
    expect(
      checkRelayConfig({
        ...good,
        maxRooms: 500,
        maxGuests: 5,
        maxMessageBytes: 64 * 1024,
        rate: { burst: 10, perSecond: 5 },
        roomCodeLength: 6,
        idleRoomMs: 60_000,
      }),
    ).toEqual([]);
  });

  it('沒有來源清單、上限設成不限制或不合理的值，都會被指出來', () => {
    expect(checkRelayConfig({ origins: [] })).toHaveLength(1);
    const bad = [
      { maxRooms: Infinity },
      { maxRooms: 0 },
      { maxGuests: 1000 },
      { maxMessageBytes: 1e12 },
      { maxMessageBytes: NaN },
      { roomCodeLength: 2 },
      { idleRoomMs: 50 },
      { idleRoomMs: Infinity },
      { rate: { burst: 0, perSecond: 10 } },
      { rate: { burst: 10, perSecond: Infinity } },
      { host: ' ' },
    ];
    for (const extra of bad)
      expect(checkRelayConfig({ ...good, ...extra }), JSON.stringify(extra)).not.toEqual([]);
  });

  it('startRelay 遇到不安全的設定就不啟動，並說明原因', async () => {
    await expect(startRelay({ origins: ['*'] })).rejects.toThrow('萬用字元');
    await expect(
      startRelay({ origins: ['https://game.example'], maxRooms: Infinity }),
    ).rejects.toThrow('maxRooms');
  });
});

describe('main.ts 啟動檢查', () => {
  const run = (env: Record<string, string>) =>
    spawnSync('node', ['--experimental-strip-types', '--no-warnings', 'src/main.ts'], {
      env: { PATH: process.env['PATH'] ?? '', ...env },
      encoding: 'utf8',
      timeout: 15_000,
    });

  it('綁在本機以外卻沒給 ORIGINS：拒絕啟動', () => {
    const result = run({ HOST: '0.0.0.0' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ORIGINS');
  });

  it('非本機 http 來源：預設拒絕；ALLOW_INSECURE_ORIGINS=1 才啟動並印警告', async () => {
    const origins = 'http://192.168.1.20:5173';
    const strict = run({ ORIGINS: origins, PORT: '0' });
    expect(strict.status).toBe(1);
    expect(strict.stderr).toContain('https');
    // 啟動成功的程序不會自己結束，所以給它訊號再看輸出
    const child = spawn('node', ['--experimental-strip-types', '--no-warnings', 'src/main.ts'], {
      env: {
        PATH: process.env['PATH'] ?? '',
        ORIGINS: origins,
        PORT: '0',
        ALLOW_INSECURE_ORIGINS: '1',
      },
    });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    await vi.waitFor(() => expect(output).toContain('中繼伺服器啟動'), { timeout: 10_000 });
    child.kill('SIGTERM');
    expect(output).toContain('ALLOW_INSECURE_ORIGINS');
    // 放寬只有 http 這一條，萬用字元照樣擋
    expect(run({ ORIGINS: '*', ALLOW_INSECURE_ORIGINS: '1' }).status).toBe(1);
  });

  it('來源含萬用字元、埠號不合法：拒絕啟動', () => {
    expect(run({ ORIGINS: '*' }).status).toBe(1);
    expect(run({ PORT: '99999' }).status).toBe(1);
    expect(run({ PORT: 'abc' }).status).toBe(1);
  });
});
