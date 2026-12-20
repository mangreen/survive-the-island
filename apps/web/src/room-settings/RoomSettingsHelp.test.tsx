import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { DEFAULT_SELECTION, RULE_GROUPS, type RoomSettingId } from './options';
import { RoomSettingsHelp } from './RoomSettingsHelp';

const RULE_IDS = Object.values(RULE_GROUPS).flat() as RoomSettingId[];
const render = (props: Partial<Parameters<typeof RoomSettingsHelp>[0]> = {}) =>
  renderToStaticMarkup(
    <RoomSettingsHelp value={DEFAULT_SELECTION} onChange={() => {}} playerCount={4} {...props} />,
  );

describe('RoomSettingsHelp', () => {
  it('規則還沒做完時：只有「進階設定」（本來就有的設定），沒有擴充、挑戰', () => {
    const html = render({ implemented: [] });
    expect(html.split('<details')).toHaveLength(2);
    expect(html).toContain(t.roomSettings.groups.advanced);
    expect(html).not.toContain(t.roomSettings.groups.challenge);
    expect(html).not.toContain(t.roomSettings.presets.expansions);
    expect(html).toContain(t.roomSettings.tileBacks.title);
  });

  it('擴充、挑戰、進階設定各是一個可收合的區塊；進階設定預設展開，擴充與挑戰預設收合', () => {
    const html = render({ implemented: RULE_IDS });
    const groups = html.split('<details').slice(1);
    expect(groups).toHaveLength(3);
    const [expansion, challenge, advanced] = groups as [string, string, string];
    expect(expansion).toContain(t.roomSettings.groups.expansion);
    expect(challenge).toContain(t.roomSettings.groups.challenge);
    expect(advanced).toContain(t.roomSettings.groups.advanced);
    expect(expansion).not.toContain(' open=""');
    expect(challenge).not.toContain(' open=""');
    expect(advanced.startsWith(' class="rule-group" open=""')).toBe(true);
    // 進階設定裡是原本那五項
    for (const id of ['tileBacks', 'creatures', 'sinking', 'placement', 'seating'] as const) {
      expect(advanced).toContain(t.roomSettings[id].title);
    }
  });

  it('只有擴充區有「全部擴充」；整個房間設定有一顆「恢復預設」', () => {
    const html = render({ implemented: RULE_IDS });
    const [expansion, challenge] = html.split('<details').slice(1) as [string, string];
    expect(expansion).toContain(t.roomSettings.presets.expansions);
    expect(challenge).not.toContain(t.roomSettings.presets.expansions);
    expect(html.split(t.roomSettings.presets.reset)).toHaveLength(2);
  });

  it('擁擠是一個三選一；大擁擠這一項只有 5 人以上才出現', () => {
    const { crowding } = t.roomSettings;
    const four = render({ implemented: RULE_IDS, playerCount: 4 });
    const five = render({ implemented: RULE_IDS, playerCount: 5 });
    expect(four.split('name="crowding"')).toHaveLength(3);
    expect(five.split('name="crowding"')).toHaveLength(4);
    expect(four).toContain(crowding.options.crowded.label);
    expect(four).not.toContain(crowding.options.packed.label);
    expect(five).toContain(crowding.options.packed.label);
    expect(four).not.toContain('name="crowded"');
    expect(four).not.toContain('name="packed"');
  });

  it('目前已完成的規則（挑戰 #1–#5、潛水骰與海豚、烏賊）：大廳有「挑戰」和「擴充」', () => {
    const html = render();
    expect(html).toContain(t.roomSettings.groups.challenge);
    expect(html).toContain(t.roomSettings.groups.expansion);
    // 烏賊強度要先選了烏賊才出現
    for (const id of [
      'lastStand',
      'headcount',
      'sunkIsland',
      'crowding',
      'dolphins',
      'squid',
    ] as const) {
      expect(html).toContain(`name="${id}"`);
    }
    expect(html).not.toContain('name="squidStrength"');
  });
});
