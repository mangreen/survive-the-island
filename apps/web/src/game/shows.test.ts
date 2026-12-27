import { neighbors } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { botDelay } from './session';
import type { GameEvent, PlayerView } from '@sti/rules';
import {
  attackMoves,
  attackTimes,
  dieTimes,
  dolphinTimes,
  rideTimes,
  holdMillis,
  showFor,
  showMillis,
  sinkTimes,
  boatTimes,
  placeTimes,
  surfaceTimes,
  tripMillis,
  tripTimes,
} from './shows';

const view = {
  explorers: [{ id: 3, owner: 0, color: 2, at: { kind: 'sea', cell: '2,0' } }],
  serpents: [],
  sharks: [{ id: 0, cell: '5,5' }],
  whales: [],
} as unknown as PlayerView;

const rolled = (die: 'serpent' | 'shark'): GameEvent => ({
  type: 'dieRolled',
  cause: 'die',
  player: 1,
  die,
});

describe('showFor', () => {
  it('受保護的泳者帶海豚游：演出和海豚移動卡一樣跳著過去，並藏起盤面上那隻海豚', () => {
    const rider = view.explorers[0]!;
    const events: GameEvent[] = [
      {
        type: 'explorerMoved',
        cause: 'move',
        player: rider.owner,
        explorerId: rider.id,
        from: { kind: 'sea', cell: '2,0' },
        to: { kind: 'sea', cell: '3,0' },
      },
      { type: 'dolphinMoved', cause: 'move', id: 4, from: '2,0', to: '3,0' },
    ];
    expect(showFor(events, view)).toEqual({
      kind: 'dolphin',
      player: rider.owner,
      explorer: rider.id,
      color: rider.color,
      token: 4,
      path: ['2,0', '3,0'],
    });
  });

  it('擲潛水骰會演出兩顆骰；場上沒有能動的棋子、直接換人時標記', () => {
    const dive: GameEvent = {
      type: 'diveRolled',
      cause: 'die',
      player: 1,
      face: 'dolphin',
      reach: 2,
    };
    expect(showFor([dive], view)).toEqual({
      kind: 'dive',
      player: 1,
      face: 'dolphin',
      reach: 2,
      wasted: false,
    });
    const next: GameEvent = { type: 'turnStarted', cause: 'turn', player: 2 };
    expect(showFor([dive, next], view)).toMatchObject({ kind: 'dive', wasted: true });
    expect(holdMillis(showFor([dive], view), false)).toBe(dieTimes(false).roll);
  });

  it('潛水骰把海豚移到別格：演出成一躍而過（沒有人跟著），時間比一般一格長', () => {
    const moved: GameEvent = { type: 'dolphinMoved', cause: 'die', id: 4, from: '2,0', to: '5,1' };
    const show = showFor([moved], view);
    expect(show).toEqual({
      kind: 'travel',
      trips: [{ key: 'dolphin:4', role: 'dolphin', via: [], from: 'sea', to: 'sea', riders: [] }],
    });
    if (show?.kind !== 'travel') throw new Error('應該是旅程演出');
    const trip = show.trips[0]!;
    expect(tripMillis(trip, true)).toBeLessThan(tripMillis(trip, false));
    expect(tripTimes(trip, false).leg).toBeGreaterThan(
      tripTimes({ ...trip, role: 'boat' }, false).leg,
    );
  });

  it('潛水骰海豚走多格：一格一格跳（每個中繼格都是一段躍出）', () => {
    const moves: GameEvent[] = [
      { type: 'dolphinMoved', cause: 'die', id: 4, from: '2,0', to: '3,0' },
      { type: 'dolphinMoved', cause: 'die', id: 4, from: '3,0', to: '4,0' },
      { type: 'dolphinMoved', cause: 'die', id: 4, from: '4,0', to: '5,1' },
    ];
    const show = showFor(moves, view);
    if (show?.kind !== 'travel') throw new Error('應該是旅程演出');
    expect(show.trips).toHaveLength(1);
    expect(show.trips[0]!.via).toHaveLength(2);
    const one = showFor(moves.slice(0, 1), view);
    if (one?.kind !== 'travel') throw new Error('應該是旅程演出');
    expect(tripMillis(show.trips[0]!, false)).toBeGreaterThan(tripMillis(one.trips[0]!, false));
  });

  it('潛水骰 D 移動海豚：潛入海中再浮出（dive 旗標），時間用潛行生物的節奏，不是躍出', () => {
    const jump: GameEvent = {
      type: 'dolphinMoved',
      cause: 'die',
      id: 4,
      from: '2,0',
      to: '5,1',
      plunge: true,
    };
    const show = showFor([jump], view);
    if (show?.kind !== 'travel') throw new Error('應該是旅程演出');
    expect(show.trips[0]).toMatchObject({ key: 'dolphin:4', role: 'dolphin', dive: true });
    const plain = showFor([{ ...jump, plunge: undefined } as unknown as GameEvent], view);
    if (plain?.kind !== 'travel') throw new Error('應該是旅程演出');
    expect(plain.trips[0]!.dive).toBeUndefined();
    expect(tripTimes(show.trips[0]!, false)).toEqual(
      tripTimes({ ...show.trips[0]!, role: 'creature', creature: 'shark' }, false),
    );
  });

  it('擲骰會演出骰面；場上沒有那種生物時另外標記', () => {
    expect(showFor([rolled('shark')], view)).toEqual({
      kind: 'die',
      player: 1,
      die: 'shark',
      wasted: false,
    });
    expect(showFor([rolled('serpent')], view)).toMatchObject({ wasted: true });
  });

  it('海豚牌把整條路徑接起來', () => {
    const move = (from: string, to: string): GameEvent => ({
      type: 'explorerMoved',
      cause: 'tile',
      player: 0,
      explorerId: 3,
      from: { kind: 'sea', cell: from },
      to: { kind: 'sea', cell: to },
    });
    const show = showFor(
      [
        { type: 'tilePlayed', cause: 'tile', player: 0, tile: 'dolphin' },
        move('0,0', '1,0'),
        move('1,0', '2,0'),
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'dolphin',
      player: 0,
      explorer: 3,
      color: 2,
      path: ['0,0', '1,0', '2,0'],
    });
    expect(showMillis(show, false)).toBe(700 + 600 * 2 + 700);
  });

  it('沒有要演的事情', () => {
    expect(showFor([{ type: 'playSkipped', cause: 'player', player: 0 }], view)).toBeNull();
    expect(showMillis(null, false)).toBe(0);
  });
});

describe('平常的移動', () => {
  const boated = {
    ...view,
    explorers: [{ id: 3, owner: 0, color: 2, at: { kind: 'boat', boat: 1 } }],
  } as unknown as PlayerView;

  it('生物潛行牌：一個生物從這格潛到那格', () => {
    const show = showFor(
      [
        { type: 'tilePlayed', cause: 'tile', player: 0, tile: 'sharkDive' },
        { type: 'creatureMoved', cause: 'tile', creature: 'shark', id: 0, from: '1,1', to: '4,4' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'travel',
      trips: [
        {
          key: 'creature:shark:0',
          role: 'creature',
          creature: 'shark',
          dive: true,
          via: [],
          from: 'sea',
          to: 'sea',
          riders: [],
        },
      ],
    });
  });

  it('骰子讓生物移動（不是潛行牌）：在海面游，不標潛行', () => {
    const show = showFor(
      [{ type: 'creatureMoved', cause: 'die', creature: 'whale', id: 1, from: '1,1', to: '2,1' }],
      view,
    );
    expect(show).toMatchObject({
      kind: 'travel',
      trips: [{ key: 'creature:whale:1', role: 'creature', creature: 'whale', dive: false }],
    });
  });

  it('烏賊被骰子移動：在海面游；鯨魚潛行牌讓它潛行', () => {
    const swim = showFor(
      [{ type: 'squidMoved', cause: 'die', id: 2, from: '1,1', to: '2,1' }],
      view,
    );
    expect(swim).toMatchObject({
      kind: 'travel',
      trips: [{ key: 'squid:2', role: 'creature' }],
    });
    // 在海面游就不標潛行
    expect(JSON.stringify(swim)).not.toContain('"dive"');
    const dive = showFor(
      [{ type: 'squidMoved', cause: 'tile', id: 2, from: '1,1', to: '4,4' }],
      view,
    );
    expect(dive).toMatchObject({ trips: [{ key: 'squid:2', role: 'creature', dive: true }] });
    // 潛水骰 D：潛入再浮出
    const plunge = showFor(
      [{ type: 'squidMoved', cause: 'die', id: 2, from: '1,1', to: '4,4', plunge: true }],
      view,
    );
    expect(plunge).toMatchObject({ trips: [{ key: 'squid:2', dive: true }] });
  });

  it('烏賊放上海面：和放船一樣從上方落下', () => {
    expect(showFor([{ type: 'squidPlaced', cause: 'sink', id: 3, cell: '2,2' }], view)).toEqual({
      kind: 'place',
      key: 'squid:3',
      cell: '2,2',
      onWater: true,
    });
  });

  it('船一步一步航行，載著的人跟著走；中途經過的格子記下來', () => {
    const boatMoved = (from: string, to: string): GameEvent => ({
      type: 'boatMoved',
      cause: 'tile',
      player: 0,
      boatId: 1,
      from,
      to,
    });
    const show = showFor([boatMoved('0,0', '1,0'), boatMoved('1,0', '2,0')], boated);
    expect(show).toMatchObject({
      kind: 'travel',
      trips: [{ key: 'boat:1', role: 'boat', via: ['1,0'], riders: ['explorer:3'] }],
    });
  });

  it('游上安全島（獲救）：抵達形態是 safe，用比較長的收尾', () => {
    const show = showFor(
      [
        {
          type: 'explorerMoved',
          cause: 'move',
          player: 0,
          explorerId: 3,
          from: { kind: 'sea', cell: '2,0' },
          to: { kind: 'safe' },
        },
      ],
      view,
    );
    expect(show).toMatchObject({ trips: [{ role: 'explorer', from: 'sea', to: 'safe' }] });
    const trip = (show as Extract<NonNullable<typeof show>, { kind: 'travel' }>).trips[0]!;
    expect(tripTimes(trip, false).tail).toBeGreaterThan(
      tripTimes({ ...trip, to: 'sea' }, false).tail,
    );
  });

  it('人上船、落海：記下出發和抵達的形態', () => {
    const onto = showFor(
      [
        {
          type: 'explorerMoved',
          cause: 'move',
          player: 0,
          explorerId: 3,
          from: { kind: 'sea', cell: '2,0' },
          to: { kind: 'boat', boat: 1 },
        },
      ],
      boated,
    );
    expect(onto).toMatchObject({ trips: [{ role: 'explorer', from: 'sea', to: 'boat' }] });
    const off = showFor(
      [
        {
          type: 'explorerMoved',
          cause: 'move',
          player: 0,
          explorerId: 3,
          from: { kind: 'tile', cell: '2,1' },
          to: { kind: 'sea', cell: '2,0' },
        },
      ],
      view,
    );
    expect(off).toMatchObject({ trips: [{ from: 'land', to: 'sea' }] });
  });

  it('演出長度：潛行有潛下、游、浮上；多走幾格就更久', () => {
    const swim = showFor(
      [{ type: 'creatureMoved', cause: 'tile', creature: 'shark', id: 0, from: '1,1', to: '4,4' }],
      view,
    )!;
    expect(showMillis(swim, false)).toBe(750 + 380 + 850);
    expect(showMillis(swim, true)).toBeLessThan(showMillis(swim, false));
  });
});

describe('翻開板塊的大場面', () => {
  const sunk: GameEvent = {
    type: 'tileSunk',
    cause: 'sink',
    player: 2,
    cell: '3,3',
    terrain: 'beach',
  };
  const fell: GameEvent = { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '3,3' };
  const reveal = (back: 'whirlpool' | 'volcano' | 'whale'): GameEvent => ({
    type: 'tileRevealed',
    cause: 'sink',
    cell: '3,3',
    back,
  });

  it('大漩渦列出所有被捲走的船、人物、生物', () => {
    const show = showFor(
      [
        sunk,
        fell,
        reveal('whirlpool'),
        { type: 'boatDestroyed', cause: 'whirlpool', boatId: 1, cell: '5,3' },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 3, cell: '3,3' },
        { type: 'creatureRemoved', cause: 'whirlpool', creature: 'shark', id: 0, cell: '4,2' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'whirlpool',
      player: 2,
      cell: '3,3',
      swallowed: ['boat:1', 'explorer:3', 'creature:shark:0'],
    });
    expect(showMillis(show, false)).toBe(800 + 2200 + 1200);
    expect(showMillis(show, true)).toBeLessThan(showMillis(show, false));
  });

  it('火山記下翻出的人和原本站在上面的人物；演完才揭曉結果', () => {
    const show = showFor(
      [sunk, fell, reveal('volcano'), { type: 'gameEnded', cause: 'volcano' }],
      view,
    );
    expect(show).toEqual({ kind: 'volcano', player: 2, cell: '3,3', caught: ['explorer:3'] });
    expect(holdMillis(show, false)).toBe(showMillis(show, false));
  });

  it('挑戰 #2、#4：火山當作大漩渦，演出和大漩渦一樣，不演爆發', () => {
    const show = showFor(
      [
        sunk,
        fell,
        { type: 'tileRevealed', cause: 'sink', cell: '3,3', back: 'volcano', asWhirlpool: true },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 3, cell: '3,3' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'whirlpool',
      player: 2,
      cell: '3,3',
      swallowed: ['explorer:3'],
    });
  });

  it('其他板塊只有單純下沉；骰子停下就能操作', () => {
    expect(showFor([sunk, reveal('whale')], view)?.kind).toBe('sink');
    const die = showFor([rolled('shark')], view);
    expect(holdMillis(die, false)).toBe(1200);
    expect(showMillis(die, false)).toBeGreaterThan(1200);
  });
});

describe('生物的場面', () => {
  const moved = (from: string, to: string): GameEvent => ({
    type: 'creatureMoved',
    cause: 'die',
    creature: 'shark',
    id: 0,
    from,
    to,
  });

  it('鯊魚游過去吃人：記下路徑和被吃的人', () => {
    const show = showFor(
      [
        moved('3,3', '4,4'),
        moved('4,4', '5,5'),
        { type: 'explorerLost', cause: 'shark', explorerId: 3, cell: '5,5' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'attack',
      creature: 'shark',
      id: 0,
      cell: '5,5',
      path: ['3,3', '4,4', '5,5'],
      wrecked: [],
      eaten: ['explorer:3'],
      fallen: [],
      spared: false,
      arrivals: [],
      expelled: [],
    });
    // 有游過去才多一段時間
    expect(showMillis(show, false)).toBeGreaterThan(
      showMillis({ ...show!, path: [] } as typeof show, false),
    );
  });

  it('人物自己游進鯊魚那一格被吃：記下他的路徑，先演他游過去、再演攻擊（不是吃到隔壁格的人）', () => {
    const swim = (from: string, to: string): GameEvent => ({
      type: 'explorerMoved',
      cause: 'move',
      player: 0,
      explorerId: 3,
      from: { kind: 'sea', cell: from },
      to: { kind: 'sea', cell: to },
    });
    const events: GameEvent[] = [
      swim('2,0', '3,0'),
      swim('3,0', '5,5'),
      { type: 'explorerLost', cause: 'shark', explorerId: 3, cell: '5,5' },
    ];
    const show = showFor(events, view);
    expect(show).toMatchObject({
      kind: 'attack',
      id: 0,
      path: [],
      eaten: ['explorer:3'],
      arrivals: [{ key: 'explorer:3', path: ['2,0', '3,0', '5,5'] }],
    });
    // 游過去要多留時間；人沒移動就不用
    const still = showFor([events[2]!], view)!;
    expect(showMillis(show, false)).toBeGreaterThan(showMillis(still, false));
    expect(attackMoves(show as Extract<typeof show, { kind: 'attack' }>)).toBe(true);
  });

  it('擲到鯨魚骰：場上沒有鯨魚但有烏賊，不算白擲', () => {
    const roll = rolled('whale' as never);
    const none = { ...view, whales: [], squids: [] } as unknown as PlayerView;
    const squidOnly = { ...none, squids: [{ id: 0, cell: '4,4' }] } as unknown as PlayerView;
    expect(showFor([roll], none)).toMatchObject({ kind: 'die', wasted: true });
    expect(showFor([roll], squidOnly)).toMatchObject({ kind: 'die', wasted: false });
  });

  it('海蛇吃泳者、同格空船留下：標記 spared（橫幅說明空船不受影響）', () => {
    const events = [
      { type: 'explorerLost', cause: 'serpent', explorerId: 3, cell: '5,5' },
    ] as const;
    const withBoat = {
      ...view,
      serpents: [{ id: 2, cell: '5,5' }],
      boats: [{ id: 1, cell: '5,5' }],
    } as unknown as PlayerView;
    expect(showFor(events, withBoat)).toMatchObject({ kind: 'attack', spared: true });
    const noBoat = { ...withBoat, boats: [] } as unknown as PlayerView;
    expect(showFor(events, noBoat)).toMatchObject({ kind: 'attack', spared: false });
  });

  it('鯨魚撞船：船毀、船上的人落水還活著；這步沒有移動就直接攻擊', () => {
    const show = showFor(
      [
        { type: 'boatDestroyed', cause: 'whale', boatId: 1, cell: '5,5' },
        { type: 'explorerFellIn', cause: 'whale', explorerId: 3, cell: '5,5' },
      ],
      { ...view, whales: [{ id: 7, cell: '5,5' }] } as unknown as PlayerView,
    );
    expect(show).toMatchObject({
      kind: 'attack',
      creature: 'whale',
      id: 7,
      path: [],
      wrecked: ['boat:1'],
      fallen: ['explorer:3'],
      eaten: [],
    });
  });

  it('防禦成功：生物被擊退', () => {
    const show = showFor(
      [
        { type: 'tilePlayed', cause: 'tile', player: 2, tile: 'sharkDefense' },
        { type: 'creatureRemoved', cause: 'defense', creature: 'shark', id: 0, cell: '5,5' },
      ],
      view,
    );
    expect(show).toEqual({ kind: 'repel', creature: 'shark', id: 0, cell: '5,5' });
  });

  it('防禦成功：烏賊被趕走', () => {
    const show = showFor(
      [
        { type: 'tilePlayed', cause: 'tile', player: 2, tile: 'whaleDefense' },
        { type: 'squidRemoved', cause: 'defense', id: 1, cell: '2,0' },
      ],
      view,
    );
    expect(show).toEqual({ kind: 'repel', creature: 'squid', id: 1, cell: '2,0' });
  });

  describe('烏賊抓人', () => {
    const lost = (cell: string): GameEvent => ({
      type: 'explorerLost',
      cause: 'squid',
      explorerId: 3,
      cell,
    });
    const withSquids = (...squids: { id: number; cell: string }[]) =>
      ({ ...view, squids }) as unknown as PlayerView;

    it('游過去再抓：路徑取這隻烏賊的移動，演出在烏賊所在的那一格（人在相鄰格）', () => {
      const show = showFor(
        [{ type: 'squidMoved', cause: 'die', id: 1, from: '-2,0', to: '0,0' }, lost('2,0')],
        withSquids({ id: 0, cell: '6,0' }, { id: 1, cell: '0,0' }),
      );
      expect(show).toEqual({
        kind: 'attack',
        creature: 'squid',
        id: 1,
        cell: '0,0',
        path: ['-2,0', '0,0'],
        wrecked: [],
        eaten: ['explorer:3'],
        fallen: [],
        spared: false,
        arrivals: [],
        expelled: [],
      });
    });

    it('動烏賊和吃人隔了幾步：事件記著是哪一隻吃的，不是旁邊另一隻（使用者 12-25 回報）', () => {
      const show = showFor(
        [{ ...lost('2,0'), squid: 1 } as GameEvent],
        withSquids({ id: 0, cell: '1,0' }, { id: 1, cell: '0,0' }),
      );
      expect(show).toMatchObject({ kind: 'attack', creature: 'squid', id: 1, cell: '0,0' });
    });

    it('這步沒有移動（例如防禦被放棄後結算）：用畫面上離那個人最近的烏賊', () => {
      const show = showFor([lost('2,0')], withSquids({ id: 5, cell: '0,0' }));
      expect(show).toMatchObject({
        kind: 'attack',
        creature: 'squid',
        id: 5,
        cell: '0,0',
        path: [],
      });
    });

    it('找不到烏賊時仍演出吃人，只是沒有替身', () => {
      const show = showFor([lost('2,0')], withSquids({ id: 5, cell: '10,2' }));
      expect(show).toMatchObject({ kind: 'attack', creature: 'squid', id: null, cell: '2,0' });
    });
  });

  describe('烏賊和鯨魚互相趕走', () => {
    it('鯨魚走進烏賊的格子：鯨魚游過去、烏賊被撞走（沒有船也一樣有演出）', () => {
      const show = showFor(
        [
          { type: 'creatureMoved', cause: 'die', creature: 'whale', id: 2, from: '4,0', to: '2,0' },
          { type: 'squidRemoved', cause: 'whale', id: 1, cell: '2,0' },
        ],
        view,
      );
      expect(show).toMatchObject({
        kind: 'attack',
        creature: 'whale',
        id: 2,
        cell: '2,0',
        path: ['4,0', '2,0'],
        wrecked: [],
        eaten: [],
        expelled: ['squid:1'],
      });
      expect(showMillis(show, false)).toBeGreaterThan(0);
    });

    it('烏賊走進鯨魚的格子：鯨魚被趕走（沒有人被吃時演趕走）', () => {
      const show = showFor(
        [{ type: 'creatureRemoved', cause: 'squid', creature: 'whale', id: 2, cell: '2,0' }],
        view,
      );
      expect(show).toEqual({ kind: 'repel', creature: 'whale', id: 2, cell: '2,0', by: 'squid' });
    });

    it('同一步有人被烏賊吃：演吃人（不被趕走的演出蓋掉）', () => {
      const show = showFor(
        [
          { type: 'creatureRemoved', cause: 'squid', creature: 'whale', id: 2, cell: '2,0' },
          { type: 'explorerLost', cause: 'squid', explorerId: 3, cell: '2,0' },
        ],
        view,
      );
      expect(show).toMatchObject({ kind: 'attack', creature: 'squid' });
    });
  });

  it('沉掉的板塊翻出鯨魚：冒出來，掉進海裡的人一起記下', () => {
    const show = showFor(
      [
        { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
        { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '2,2' },
        { type: 'tileRevealed', cause: 'sink', cell: '2,2', back: 'whale' },
        { type: 'creaturePlaced', cause: 'sink', creature: 'whale', id: 4, cell: '2,2' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'surface',
      player: 1,
      creature: 'whale',
      id: 4,
      cell: '2,2',
      caught: ['explorer:3'],
    });
  });

  it('大漩渦捲走東西時，不當成生物攻擊', () => {
    const show = showFor(
      [
        { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
        { type: 'tileRevealed', cause: 'sink', cell: '2,2', back: 'whirlpool' },
        { type: 'boatDestroyed', cause: 'whirlpool', boatId: 1, cell: '2,2' },
      ],
      view,
    );
    expect(show?.kind).toBe('whirlpool');
  });
});

describe('演出節奏', () => {
  it('海蛇攻擊、鯊魚躍出比原本快；游動速度以鯊魚為基準', () => {
    expect(attackTimes(false, true, 'serpent').strike).toBeLessThan(
      attackTimes(false, true).strike,
    );
    expect(attackTimes(false, true, 'shark').strike).toBe(attackTimes(false, true).strike);
    expect(surfaceTimes(false, 'shark').rise).toBeLessThan(surfaceTimes(false).rise);
    expect(surfaceTimes(false, 'whale').rise).toBe(surfaceTimes(false).rise);
    const cruise = (creature: 'serpent' | 'whale') =>
      tripTimes(
        {
          key: 'c',
          role: 'creature',
          creature,
          dive: false,
          via: [],
          from: 'sea',
          to: 'sea',
          riders: [],
        },
        false,
      );
    // 游動速度以鯊魚為基準：海蛇慢 6%，鯨魚比海蛇再慢 6%
    const shark = tripTimes(
      {
        key: 's',
        role: 'creature',
        creature: 'shark',
        dive: false,
        via: [],
        from: 'sea',
        to: 'sea',
        riders: [],
      },
      false,
    ).leg;
    expect(shark / cruise('serpent').leg).toBeCloseTo(0.94, 5);
    expect(cruise('serpent').leg / cruise('whale').leg).toBeCloseTo(0.94, 5);
  });

  it('板塊單純沉下去（收進手裡）：有下沉演出，掉進海裡的人一起記下', () => {
    const show = showFor(
      [
        { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
        { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '2,2' },
        { type: 'tileKept', cause: 'sink', player: 1 },
      ],
      view,
    );
    expect(show).toEqual({ kind: 'sink', player: 1, cell: '2,2', caught: ['explorer:3'] });
    expect(showMillis(show, false)).toBe(sinkTimes(false, 1).sink + sinkTimes(false, 1).after);
    expect(sinkTimes(true, 1).sink).toBeLessThan(sinkTimes(false, 1).sink);
    // 有人掉進海裡就演慢一點，讓人有時間浮上來
    expect(sinkTimes(false, 1).sink).toBeGreaterThan(sinkTimes(false).sink);
    expect(surfaceTimes(false, 'whale', 2).sink).toBeGreaterThan(surfaceTimes(false, 'whale').sink);
  });

  it('開局放人物或船：從上方落下，電腦會等演完', () => {
    const person = showFor(
      [{ type: 'explorerPlaced', cause: 'setup', player: 0, color: 0, explorerId: 4, cell: '1,1' }],
      view,
    );
    expect(person).toEqual({ kind: 'place', key: 'explorer:4', cell: '1,1', onWater: false });
    const boatShown = showFor(
      [{ type: 'boatPlaced', cause: 'setup', player: 0, boatId: 2, cell: '3,3' }],
      view,
    );
    expect(boatShown).toEqual({ kind: 'place', key: 'boat:2', cell: '3,3', onWater: true });
    const { drop, after } = placeTimes(false);
    expect(showMillis(person, false)).toBe(drop + after);
    expect(placeTimes(true).drop).toBeLessThan(drop);
  });

  it('翻出船：板塊沉下去、船浮出來，落海的人記下；有人時演得比較慢', () => {
    const show = showFor(
      [
        { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
        { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '2,2' },
        { type: 'tileRevealed', cause: 'sink', cell: '2,2', back: 'boat' },
        { type: 'boatPlaced', cause: 'sink', player: 1, boatId: 5, cell: '2,2' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'boat',
      player: 1,
      boatId: 5,
      cell: '2,2',
      caught: ['explorer:3'],
    });
    expect(boatTimes(false, 1).sink).toBe(sinkTimes(false, 1).sink);
    expect(boatTimes(false, 1).sink).toBeGreaterThan(boatTimes(false).sink);
    expect(boatTimes(true, 1).rise).toBeLessThan(boatTimes(false, 1).rise);
    const { sink, rise, after } = boatTimes(false, 1);
    expect(showMillis(show, false)).toBe(sink + rise + after);
  });

  it('沉下去又有大場面時，大場面優先；沒有板塊下沉就沒有下沉演出', () => {
    const whirl = showFor(
      [
        { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
        { type: 'tileRevealed', cause: 'sink', cell: '2,2', back: 'whirlpool' },
      ],
      view,
    );
    expect(whirl?.kind).toBe('whirlpool');
    expect(showFor([{ type: 'turnStarted', cause: 'turn', player: 0 }], view)).toBeNull();
  });

  it('電腦下一步一定等演出演完：沉板塊的步驟至少等下沉演出的全長（快慢都一樣）', () => {
    const events: GameEvent[] = [
      { type: 'tileSunk', cause: 'sink', player: 1, cell: '2,2', terrain: 'beach' },
      { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '2,2' },
      { type: 'tileKept', cause: 'sink', player: 1 },
    ];
    const playing = { ...view, phase: { kind: 'turn' } } as unknown as PlayerView;
    for (const fast of [false, true]) {
      const show = showFor(events, playing);
      expect(show?.kind).toBe('sink');
      expect(botDelay(events, playing, fast)).toBeGreaterThanOrEqual(showMillis(show, fast));
    }
  });
});

describe('海豚載人的演出長度', () => {
  const show = {
    kind: 'dolphin',
    player: 0,
    explorer: 1,
    color: 0,
    path: ['0,0', '1,0', '2,0'],
  } as const;

  it('按「加速」會縮短：每一段都乘上加速比例，總長變短', () => {
    const normal = dolphinTimes(false);
    const fast = dolphinTimes(true);
    expect(fast.surface).toBeLessThan(normal.surface);
    expect(fast.step).toBeLessThan(normal.step);
    expect(fast.dive).toBeLessThan(normal.dive);
    expect(showMillis(show, true)).toBeLessThan(showMillis(show, false));
    expect(showMillis(show, true)).toBeCloseTo(showMillis(show, false) * 0.6, 5);
  });
});

describe('海豚離開保護的泳者（潛水骰）：先演海豚游走，再演生物吃人', () => {
  const events: GameEvent[] = [
    { type: 'dolphinMoved', cause: 'die', id: 0, from: '10,0', to: '8,0' },
    { type: 'explorerLost', cause: 'shark', explorerId: 3, cell: '10,0' },
    { type: 'turnStarted', cause: 'turn', player: 1 },
  ];
  const seen = { ...view, sharks: [{ id: 0, cell: '10,0' }] } as unknown as PlayerView;

  it('攻擊演出前面帶著海豚的移動，不會被吃人蓋掉', () => {
    const show = showFor(events, seen);
    expect(show).toMatchObject({ kind: 'attack', creature: 'shark', eaten: ['explorer:3'] });
    expect(show?.kind === 'attack' ? show.prelude : []).toMatchObject([
      { key: 'dolphin:0', role: 'dolphin' },
    ]);
  });

  it('總長度 = 攻擊 + 海豚移動；沒有海豚移動時維持原樣', () => {
    const withDolphin = showFor(events, seen)!;
    const without = showFor(events.slice(1), seen)!;
    expect(without.kind === 'attack' ? without.prelude : 1).toBeUndefined();
    expect(showMillis(withDolphin, false)).toBeGreaterThan(showMillis(without, false));
  });
});

describe('烏賊先趕走鯨魚、同一步再吃人：先演鯨魚被打飛，再演吃人', () => {
  const events: GameEvent[] = [
    { type: 'creatureRemoved', cause: 'squid', creature: 'whale', id: 2, cell: '4,4' },
    { type: 'explorerLost', cause: 'squid', explorerId: 5, cell: '4,4' },
    { type: 'turnStarted', cause: 'turn', player: 1 },
  ] as GameEvent[];
  const seen = { ...view, squids: [{ id: 0, cell: '4,4' }] } as unknown as PlayerView;

  it('吃人演出帶著被趕走的鯨魚（不是只演鯨魚被趕、也不是只演吃人）', () => {
    const show = showFor(events, seen);
    expect(show).toMatchObject({ kind: 'attack', creature: 'squid', eaten: ['explorer:5'] });
    expect(show?.kind === 'attack' ? show.driven : []).toEqual([
      { creature: 'whale', id: 2, cell: '4,4' },
    ]);
  });

  it('只趕走鯨魚沒有吃人：仍是單純的「鯨魚被趕走」', () => {
    expect(showFor(events.slice(0, 1), seen)).toMatchObject({ kind: 'repel', by: 'squid' });
  });

  it('總長度 = 吃人 + 打飛；沒有鯨魚時不變', () => {
    const chained = showFor(events, seen)!;
    const plain = showFor(
      events.filter((e) => e.type !== 'creatureRemoved'),
      seen,
    )!;
    expect(plain.kind === 'attack' ? plain.driven : 1).toBeUndefined();
    expect(showMillis(chained, false)).toBeGreaterThan(showMillis(plain, false));
  });
});

describe('載人的船開進生物的格子：先演船開過去，再演攻擊', () => {
  const crewed = {
    ...view,
    // 事件之後的畫面：船毀了，船上的人已經落水在同一格
    explorers: [{ id: 3, owner: 0, color: 2, at: { kind: 'sea', cell: '5,4' } }],
    boats: [],
    whales: [{ id: 0, cell: '5,4' }],
    sharks: [],
  } as unknown as PlayerView;
  const events: GameEvent[] = [
    { type: 'boatMoved', cause: 'move', player: 0, boatId: 1, from: '4,4', to: '5,4' },
    { type: 'boatDestroyed', cause: 'whale', boatId: 1, cell: '5,4' },
    { type: 'explorerFellIn', cause: 'whale', explorerId: 3, cell: '5,4' },
  ] as GameEvent[];

  it('攻擊演出前面帶著船的航行，船上的人跟著船走（畫面上人已經落水，以落水事件為準）', () => {
    const show = showFor(events, crewed);
    expect(show).toMatchObject({ kind: 'attack', creature: 'whale', wrecked: ['boat:1'] });
    expect(show?.kind === 'attack' ? show.prelude : []).toMatchObject([
      { key: 'boat:1', role: 'boat', riders: ['explorer:3'] },
    ]);
  });

  it('總長度 = 攻擊 + 航行；船不是在這一步開進去的就沒有航行', () => {
    const sailed = showFor(events, crewed)!;
    const parked = showFor(events.slice(1), crewed)!;
    expect(parked.kind === 'attack' ? parked.prelude : 1).toBeUndefined();
    expect(showMillis(sailed, false)).toBeGreaterThan(showMillis(parked, false));
  });

  it('海蛇一樣先演船航行', () => {
    const serpent = {
      ...crewed,
      whales: [],
      serpents: [{ id: 0, cell: '5,4' }],
    } as unknown as PlayerView;
    const show = showFor(
      [
        events[0]!,
        { type: 'boatDestroyed', cause: 'serpent', boatId: 1, cell: '5,4' },
        { type: 'explorerFellIn', cause: 'serpent', explorerId: 3, cell: '5,4' },
      ] as GameEvent[],
      serpent,
    );
    expect(show?.kind === 'attack' ? show.prelude : []).toMatchObject([{ key: 'boat:1' }]);
  });
});

describe('防禦牌擊退：先演出牌的人出擊，才出現星星、生物被打飛', () => {
  const at = (cell: string) => ({ kind: 'sea', cell }) as const;
  const board = {
    ...view,
    explorers: [
      { id: 1, owner: 0, color: 0, at: at('5,4') },
      { id: 2, owner: 1, color: 1, at: at('5,4') },
      { id: 3, owner: 1, color: 1, at: at('9,9') },
    ],
    boats: [],
  } as unknown as PlayerView;
  const played = (player: number) =>
    ({ type: 'tilePlayed', cause: 'tile', player, tile: 'sharkDefense' }) as GameEvent;
  const removed = {
    type: 'creatureRemoved',
    cause: 'defense',
    creature: 'shark',
    id: 0,
    cell: '5,4',
  } as GameEvent;

  it('出牌的人在那一格的人物先出擊（不是同格別人的人物）', () => {
    expect(showFor([played(1), removed], board)).toMatchObject({
      kind: 'repel',
      creature: 'shark',
      defender: 'explorer:2',
    });
    expect(showFor([played(0), removed], board)).toMatchObject({ defender: 'explorer:1' });
  });

  it('出擊多花一段時間；沒有人物在那一格（或相鄰格）就不演出擊', () => {
    const armed = showFor([played(1), removed], board)!;
    const far = { ...board, explorers: [board.explorers[2]!] } as unknown as PlayerView;
    const bare = showFor([played(1), removed], far)!;
    expect(bare).not.toHaveProperty('defender');
    expect(showMillis(armed, false)).toBeGreaterThan(showMillis(bare, false));
  });

  it('烏賊被防禦擋下：岸上相鄰格的人物出擊', () => {
    const shore = {
      ...board,
      explorers: [{ id: 4, owner: 1, color: 1, at: { kind: 'tile', cell: neighbors('0,0')[0]! } }],
    } as unknown as PlayerView;
    const squid = showFor(
      [played(1), { type: 'squidRemoved', cause: 'defense', id: 0, cell: '0,0' } as GameEvent],
      shore,
    );
    expect(squid).toMatchObject({ kind: 'repel', creature: 'squid', defender: 'explorer:4' });
  });
});

describe('rideTimes：海豚載人的演出時間', () => {
  it('海豚移動卡：海豚要先浮出、最後潛下', () => {
    for (const fast of [false, true]) {
      const times = rideTimes({}, fast);
      expect(times).toEqual(dolphinTimes(fast));
      expect(times.surface).toBeGreaterThan(0);
      expect(times.dive).toBeGreaterThan(0);
    }
  });

  it('帶著自己的海豚游：不浮出也不潛下，只剩每一格的時間', () => {
    for (const fast of [false, true]) {
      expect(rideTimes({ token: 4 }, fast)).toEqual({
        surface: 0,
        step: dolphinTimes(fast).step,
        dive: 0,
      });
    }
  });
});
