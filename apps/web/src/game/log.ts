/**
 * 把事件寫成「誰做了什麼、因為什麼、結果怎樣」。事件都是公開的；
 * 唯一的私人資訊是自己剛收下的板塊，由呼叫端從自己的畫面資料帶進來。
 */
import type { GameEvent, HandKind, PlayerId } from '@sti/rules';
import { t } from '../i18n';
import { cardText, spaced, whaleFaceName, type NameOf, type SquidMode } from './describe';

export interface LogStep {
  /** 第幾步發生的 */
  readonly step: number;
  readonly events: readonly GameEvent[];
  /** 這一步自己收下的板塊；別人收的一律沒有 */
  readonly gained?: HandKind;
}

export type LogItem =
  | { readonly kind: 'turn'; readonly step: number; readonly player: PlayerId }
  | {
      readonly kind: 'news';
      /** 這局第幾件事，從 1 開始；之後發生的事不會改到前面的號碼 */
      readonly no: number;
      readonly step: number;
      readonly lines: readonly string[];
    };

export interface LogNames {
  readonly name: NameOf;
  /** 人物是誰的；離場的人物也查得到 */
  readonly ownerOf: (explorer: number) => PlayerId;
  /** 生物由擲骰的人移動（不是自然模式） */
  readonly creaturesSteered: boolean;
  /** 烏賊模式；沒給就當作沒開烏賊 */
  readonly squid?: SquidMode;
}

/** 玩家需要停下來看清楚的事 */
const IMPORTANT: ReadonlySet<GameEvent['type']> = new Set([
  'tileSunk',
  'tileRevealed',
  'tilePlayed',
  'boatDestroyed',
  'explorerFellIn',
  'explorerLost',
  'explorerRescued',
  'creatureRemoved',
]);

export const isImportant = (events: readonly GameEvent[]): boolean =>
  events.some((event) => IMPORTANT.has(event.type));

/** 同一種事合成一句：n 是發生幾次，文字以最後一次為準 */
interface Clause {
  count: number;
  text: (count: number) => string;
}

/** roller 是最近一次擲生物骰的人；移動生物的事件本身沒有記是誰 */
function sentences(
  { events, gained }: LogStep,
  { name, ownerOf, creaturesSteered, squid = 'off' }: LogNames,
  roller: PlayerId | null,
): string[] {
  const text = t.game.log;
  const creatures = t.game.creatures;
  /** 擲到的骰面叫什麼：鯨魚面依烏賊模式 */
  const dieLabel = (die: keyof typeof creatures) =>
    die === 'whale' ? whaleFaceName(squid) : creatures[die];
  const clauses = new Map<string, Clause>();
  const say = (key: string, render: Clause['text'], times = 1) => {
    const count = (clauses.get(key)?.count ?? 0) + times;
    clauses.set(key, { count, text: render });
  };
  const whose = (explorer: number) => name(ownerOf(explorer));

  for (const event of events) {
    switch (event.type) {
      case 'explorerPlaced':
        say(`place ${event.player}`, (n) => text.placed(name(event.player), n));
        break;
      case 'boatPlaced':
        if (event.cause === 'setup') {
          say(`placeBoat ${event.player}`, (n) => text.placedBoat(name(event.player), n));
        }
        break;
      case 'explorerMoved': {
        const { player, explorerId, from, to, cause } = event;
        const end = to.kind === 'sea' && from.kind === 'sea' ? 'swim' : to.kind;
        say(`walk ${explorerId} ${cause}`, (n) =>
          cause === 'tile'
            ? text.carried(name(player), n)
            : text.walked(name(player), n, text.ends[end]),
        );
        break;
      }
      case 'boatMoved':
        if (event.cause === 'tile') {
          say(`drift ${event.boatId}`, () => text.drifted(name(event.player)));
          break;
        }
        say(`sail ${event.boatId} ${event.cause}`, (n) => text.sailed(name(event.player), n));
        break;
      case 'creatureMoved': {
        const kind = creatures[event.creature];
        say(`creature ${event.creature} ${event.id}`, (n) => {
          if (event.cause === 'tile') return text.dived(kind);
          return creaturesSteered && roller !== null
            ? text.steered(name(roller), kind, n)
            : text.crawled(kind, n);
        });
        break;
      }
      case 'squidPlaced':
        say('squidPlaced', () => text.squidPlaced);
        break;
      case 'squidMoved':
        say(`squid ${event.id}`, (n) => {
          if (event.cause === 'tile') return text.dived(text.squidName);
          return creaturesSteered && roller !== null
            ? text.steered(name(roller), text.squidName, n)
            : text.crawled(text.squidName, n);
        });
        break;
      case 'squidRemoved':
        say(`squidGone ${event.cause} ${event.id}`, (n) =>
          event.cause === 'whirlpool'
            ? text.squidRemoved.whirlpool(n)
            : event.cause === 'defense'
              ? text.squidRemoved.defense(cardText('whaleDefense', squid).label)
              : text.squidRemoved.whale,
        );
        break;
      case 'tilePlayed':
        say(`card ${event.player} ${event.tile}`, () =>
          text.played(name(event.player), cardText(event.tile, squid).label),
        );
        break;
      case 'tileSunk':
        say('sunk', () => text.sunk(name(event.player), t.game.places[event.terrain]));
        break;
      case 'tileKept':
        say('kept', () =>
          gained
            ? text.keptMine(cardText(gained, squid).label)
            : text.keptSecret(name(event.player)),
        );
        break;
      case 'tileRevealed':
        say('revealed', () =>
          event.asWhirlpool
            ? text.revealed.volcanoWhirlpool
            : event.back === 'whale' && squid !== 'off'
              ? t.game.revealedWhale[squid]
              : text.revealed[event.back],
        );
        break;
      case 'boatMissing':
        say('boatMissing', () => text.boatMissing);
        break;
      case 'boatDestroyed':
        say(`wreck ${event.cause}`, (n) => text.wrecked[event.cause](n));
        break;
      case 'dolphinPlaced':
        say('dolphinPlaced', () => text.dolphinPlaced);
        break;
      case 'dolphinProtects':
        say(`protect ${event.explorerId}`, () => text.dolphinProtects(whose(event.explorerId)));
        break;
      case 'dolphinMoved':
        say(`dolphin ${event.id}`, () => text.dolphinMoved);
        break;
      case 'dolphinRemoved':
        say(`dolphinGone ${event.id}`, () => text.dolphinRemoved);
        break;
      case 'explorerFellIn':
        say(`fell ${event.cause} ${whose(event.explorerId)}`, (n) =>
          text.fell[event.cause](whose(event.explorerId), n),
        );
        break;
      case 'explorerLost':
        say(`lost ${event.cause} ${whose(event.explorerId)}`, (n) =>
          text.lost[event.cause](whose(event.explorerId), n),
        );
        break;
      case 'explorerBoarded':
        say(`boarded ${whose(event.explorerId)}`, (n) => text.boarded(whose(event.explorerId), n));
        break;
      case 'creatureRemoved': {
        const kind = creatures[event.creature];
        say(`gone ${event.cause} ${event.creature}`, (n) =>
          event.cause === 'defense'
            ? text.repelled(kind)
            : event.cause === 'squid'
              ? text.whaleEaten
              : text.swept(kind, n),
        );
        break;
      }
      case 'diveRolled':
        say('die', () =>
          text.diveRolled(
            name(event.player),
            event.face === 'whale' ? whaleFaceName(squid) : text.diveFaces[event.face],
            text.diveReaches[event.reach],
          ),
        );
        if (events.some((e) => e.type === 'turnStarted')) {
          say('wasted', () => text.wastedDive);
        }
        break;
      case 'dieRolled':
        say('die', () => text.rolled(name(event.player), dieLabel(event.die)));
        // 場上沒有那種生物時，擲完直接換人
        if (events.some((e) => e.type === 'turnStarted')) {
          say('wasted', () => text.wasted(dieLabel(event.die)));
        }
        break;
      case 'creatureSkipped':
        say('still', () =>
          event.cause === 'die' ? text.stayed : text.skipped(name(event.player)),
        );
        break;
      case 'defenseDeclined':
        say(`declined ${event.player}`, () => text.declined(name(event.player)));
        break;
      default:
      // 上岸、生物出現、遊戲結束已經寫在造成它的那一句裡；其他事件不用說
    }
  }
  return [...clauses.values()].map((clause) => clause.text(clause.count));
}

/** 只有走同一個棋子的步驟，回傳那個棋子；電腦一次走一步，紀錄上要接成一句 */
function walker(events: readonly GameEvent[]): string | null {
  const [first, ...rest] = events.filter((event) => event.type !== 'moveEnded');
  if (!first || rest.length > 0) return null;
  if (first.type === 'explorerMoved' && first.cause === 'move') {
    return `explorer ${first.explorerId}`;
  }
  return first.type === 'boatMoved' && first.cause === 'move' ? `boat ${first.boatId}` : null;
}

/** 依發生順序；同一個棋子連續走的步數合在一起 */
export function logItems(history: readonly LogStep[], names: LogNames): LogItem[] {
  const wording: LogNames = { ...names, name: spaced(names.name) };
  const chunks: { piece: string | null; entry: LogStep }[] = [];
  for (const entry of history) {
    const piece = walker(entry.events);
    const last = chunks.at(-1);
    if (piece !== null && last?.piece === piece) {
      const events = [...last.entry.events.filter((e) => e.type !== 'moveEnded'), ...entry.events];
      last.entry = { step: entry.step, events };
    } else chunks.push({ piece, entry });
  }

  let roller: PlayerId | null = null;
  let count = 0;
  return chunks.flatMap(({ entry }): LogItem[] => {
    for (const event of entry.events) {
      if (event.type === 'dieRolled' || event.type === 'diveRolled') roller = event.player;
    }
    const lines = sentences(entry, wording, roller);
    const items: LogItem[] =
      lines.length > 0 ? [{ kind: 'news', no: ++count, step: entry.step, lines }] : [];
    for (const event of entry.events) {
      if (event.type === 'turnStarted') {
        items.push({ kind: 'turn', step: entry.step, player: event.player });
      }
    }
    return items;
  });
}
