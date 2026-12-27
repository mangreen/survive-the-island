import type { PlayerView } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { cardText, squidModeOf, whaleFaceName } from './describe';
import { cardStatus, promptText } from './labels';
import { logItems, type LogNames, type LogStep } from './log';

const names = (squid?: 'add' | 'replace'): LogNames => ({
  name: (player) => `玩家${player}號`,
  ownerOf: () => 1,
  creaturesSteered: true,
  ...(squid ? { squid } : {}),
});
const lines = (steps: LogStep[], squid?: 'add' | 'replace') =>
  logItems(steps, names(squid)).flatMap((item) => (item.kind === 'news' ? item.lines : []));

const MODES = [undefined, 'add', 'replace'] as const;

describe('烏賊加入或取代鯨魚時，不再只說鯨魚', () => {
  it('骰面名：沒開叫鯨魚、加入叫鯨魚／烏賊、取代叫烏賊', () => {
    expect(whaleFaceName('off')).toBe('鯨魚');
    expect(whaleFaceName('add')).toBe('鯨魚／烏賊');
    expect(whaleFaceName('replace')).toBe('烏賊');
  });

  it('擲到鯨魚面的紀錄與「場上沒有」的說明跟著模式', () => {
    const step: LogStep = {
      step: 1,
      events: [
        { type: 'dieRolled', cause: 'die', player: 2, die: 'whale' },
        { type: 'turnStarted', player: 3 } as never,
      ],
    };
    const [off, add, replace] = MODES.map((mode) => lines([step], mode).join(''));
    expect(off).toContain('擲出鯨魚');
    expect(add).toContain('擲出鯨魚／烏賊');
    expect(add).toContain('場上沒有鯨魚／烏賊');
    expect(replace).toContain('擲出烏賊');
    expect(replace).not.toContain('鯨魚');
  });

  it('潛水骰的鯨魚面也一樣', () => {
    const step: LogStep = {
      step: 1,
      events: [{ type: 'diveRolled', cause: 'die', player: 2, face: 'whale', reach: 2 } as never],
    };
    expect(lines([step], 'add').join('')).toContain('鯨魚／烏賊');
    expect(lines([step], 'replace').join('')).toContain('烏賊');
    expect(lines([step], 'replace').join('')).not.toContain('鯨魚');
  });

  it('翻開鯨魚板塊：取代時不說會出現鯨魚', () => {
    const step: LogStep = {
      step: 1,
      events: [{ type: 'tileRevealed', cause: 'sink', cell: '1,1', back: 'whale' } as never],
    };
    expect(lines([step]).join('')).toContain('這一格出現一隻鯨魚。');
    expect(lines([step], 'add').join('')).toContain('烏賊另外放');
    expect(lines([step], 'replace').join('')).not.toContain('出現一隻鯨魚');
  });

  it('鯨魚防禦、鯨魚潛行兩張牌：加入時說明含烏賊，取代時改名叫烏賊', () => {
    expect(cardText('whaleDefense', 'off').label).toBe('鯨魚防禦');
    expect(cardText('whaleDefense', 'add').effect).toContain('烏賊');
    expect(cardText('whaleDefense', 'add').label).toBe('鯨魚防禦');
    expect(cardText('whaleDive', 'replace')).toMatchObject({ label: '烏賊潛行' });
    expect(cardText('whaleDive', 'replace').effect).not.toContain('鯨魚');
    // 其他牌不受影響
    expect(cardText('sharkDefense', 'replace').label).toBe('鯊魚防禦');
  });

  it('手牌狀態說明與潛水骰的提示也跟著模式', () => {
    const view = (squid: string, phase: unknown) =>
      ({ you: 0, settings: { rules: { squid } }, phase }) as unknown as PlayerView;
    expect(cardStatus(view('replace', {}), 'whaleDefense', false)).toBe(
      '防禦牌：烏賊要攻擊你時，才會問你要不要用。',
    );
    expect(cardStatus(view('add', {}), 'whaleDefense', false)).toContain('鯨魚或烏賊');
    const dive = { kind: 'turn', step: 'dive', player: 0, face: 'whale', reach: 2 };
    expect(promptText(view('replace', dive), [])).toContain('烏賊');
    expect(promptText(view('replace', dive), [])).not.toContain('鯨魚');
    expect(promptText(view('off', dive), [])).toContain('鯨魚');
  });

  it('模式取自房間設定', () => {
    expect(squidModeOf({} as never)).toBe('off');
    expect(squidModeOf({ rules: { squid: 'replace' } } as never)).toBe('replace');
  });
});
