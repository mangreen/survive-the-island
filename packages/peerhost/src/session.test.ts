/**
 * 「第二消費者」測試：不碰輪替制遊戲套件，只用連線層，自訂訊息與字串身分，
 * 證明連線層對遊戲一無所知——king-of-tokyo 這類自有協定的遊戲可以直接用。
 */
import { describe, expect, it } from 'vitest';
import { loopbackPair } from './link';
import {
  createHub,
  createPeerClient,
  type FromHub,
  type Hub,
  type PeerClient,
  type PeerId,
  type ToHub,
} from './session';

const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** 自訂的聊天室協定，和輪替制遊戲毫無關係 */
type ChatIn = { kind: 'say'; text: string } | { kind: 'rename'; name: string };
type ChatOut = { kind: 'said'; from: string; text: string } | { kind: 'roster'; names: string[] };

const VERSION = 7;

function chatRoom(capacity = 3) {
  const names = new Map<PeerId, string>();
  const left: PeerId[] = [];
  const joined: [PeerId, boolean][] = [];
  let tokens = 0;
  const roster = () => {
    for (const id of hub.connected()) hub.send(id, { kind: 'roster', names: [...names.values()] });
  };
  const hub: Hub<ChatOut> = createHub<ChatOut>({
    version: VERSION,
    newToken: () => `tok-${tokens++}`,
    admit: (taken) => {
      if (taken.size >= capacity) return null;
      let n = 1;
      while (taken.has(`guest${n}`)) n++;
      return `guest${n}`;
    },
    onJoin(id, resumed) {
      joined.push([id, resumed]);
      if (!resumed) names.set(id, String(id));
      roster();
    },
    onMessage(id, body) {
      const message = body as ChatIn;
      if (message.kind === 'say') {
        for (const to of hub.connected()) {
          hub.send(to, { kind: 'said', from: names.get(id)!, text: message.text });
        }
      } else if (message.kind === 'rename') {
        names.set(id, message.name);
        roster();
      }
    },
    onLeave: (id) => void left.push(id),
  });
  const connect = (token?: string, version = VERSION): PeerClient<ChatOut, ChatIn> => {
    const [clientEnd, hubEnd] = loopbackPair<ToHub, FromHub<ChatOut>>();
    hub.attach(hubEnd);
    return createPeerClient<ChatOut, ChatIn>(clientEnd, {
      version,
      ...(token === undefined ? {} : { token }),
    });
  };
  return { hub, connect, joined, left, names };
}

describe('連線層（自訂協定的聊天室）', () => {
  it('客人領到字串身分與憑證；訊息內容原樣往返', async () => {
    const room = chatRoom();
    const a = room.connect();
    const b = room.connect();
    const heard: ChatOut[] = [];
    b.onMessage((m) => heard.push(m));
    await settle();
    expect([a.id, b.id]).toEqual(['guest1', 'guest2']);
    expect([a.status, a.token]).toEqual(['ready', 'tok-0']);
    expect(a.send({ kind: 'rename', name: '小明' })).toBe(true);
    await settle();
    a.send({ kind: 'say', text: '嗨' });
    await settle();
    expect(heard.at(-1)).toEqual({ kind: 'said', from: '小明', text: '嗨' });
    expect(heard.some((m) => m.kind === 'roster' && m.names.includes('小明'))).toBe(true);
  });

  it('滿了拒絕；協定版本不同拒絕且不進房', async () => {
    const room = chatRoom(1);
    const first = room.connect();
    const full = room.connect();
    const old = room.connect(undefined, VERSION - 1);
    await settle();
    expect(first.status).toBe('ready');
    expect([full.status, full.denied]).toEqual(['denied', 'full']);
    expect([old.status, old.denied]).toEqual(['denied', 'bad-version']);
    expect(room.joined).toHaveLength(1);
  });

  it('斷線後身分保留，帶憑證回來是同一個人；憑證是亂編的就被拒絕', async () => {
    const room = chatRoom();
    const a = room.connect();
    await settle();
    const token = a.token!;
    a.close();
    await settle();
    expect(room.left).toEqual(['guest1']);
    const fake = room.connect('tok-999');
    const back = room.connect(token);
    const fresh = room.connect(); // guest1 的身分還被保留，新客人拿到 guest2
    await settle();
    expect([fake.status, fake.denied]).toEqual(['denied', 'bad-token']);
    expect([back.status, back.id, back.resumed]).toEqual(['ready', 'guest1', true]);
    expect(fresh.id).toBe('guest2');
    expect(room.joined.at(-2)).toEqual(['guest1', true]);
  });

  it('同一個身分只留最新的連線，舊的被關掉', async () => {
    const room = chatRoom();
    const a = room.connect();
    await settle();
    const again = room.connect(a.token!);
    await settle();
    expect(a.status).toBe('closed');
    expect(again.status).toBe('ready');
    expect(room.hub.connected()).toEqual(['guest1']);
  });

  it('還沒打招呼的連線什麼都不能做；亂訊息不影響房主', async () => {
    const room = chatRoom();
    const [clientEnd, hubEnd] = loopbackPair<ToHub, FromHub<ChatOut>>();
    room.hub.attach(hubEnd);
    clientEnd.send({ t: 'msg', body: { kind: 'say', text: '偷說話' } });
    for (const junk of [null, 5, 'x', [], { t: 'hello' }, { t: 'hello', v: VERSION, token: 5 }]) {
      clientEnd.send(junk as unknown as ToHub);
    }
    await settle();
    expect(room.joined).toHaveLength(0);
    const ok = room.connect();
    await settle();
    expect(ok.status).toBe('ready');
  });

  it('送給沒連線的身分會回傳 false；還沒入座的客人送訊息被丟掉', async () => {
    const room = chatRoom();
    const a = room.connect();
    expect(a.send({ kind: 'say', text: 'x' })).toBe(false); // 還沒收到房主的回覆
    await settle();
    a.close();
    await settle();
    expect(room.hub.send('guest1', { kind: 'roster', names: [] })).toBe(false);
  });
});
