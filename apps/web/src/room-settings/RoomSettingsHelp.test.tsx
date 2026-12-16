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
  it('規則還沒做完時，畫面跟 M7 一樣：沒有分組、沒有快捷按鈕', () => {
    const html = render({ implemented: [] });
    expect(html).not.toContain('rule-group');
    expect(html).not.toContain(t.roomSettings.presets.base);
    expect(html).toContain(t.roomSettings.tileBacks.title);
  });

  it('擴充與挑戰分組收合，各有「全部關閉」；只有擴充有「全部擴充」', () => {
    const html = render({ implemented: RULE_IDS });
    const groups = html.split('<details').slice(1);
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => !g.startsWith(' class="rule-group" open'))).toBe(true);
    const [expansion, challenge] = groups as [string, string];
    expect(expansion).toContain(t.roomSettings.groups.expansion);
    expect(expansion).toContain(t.roomSettings.presets.expansions);
    expect(expansion).toContain(t.roomSettings.presets.base);
    expect(challenge).toContain(t.roomSettings.groups.challenge);
    expect(challenge).not.toContain(t.roomSettings.presets.expansions);
    expect(challenge).toContain(t.roomSettings.presets.base);
  });

  it('大擁擠只有 5 人以上才出現', () => {
    const title = t.roomSettings.packed.title;
    expect(render({ implemented: RULE_IDS, playerCount: 4 })).not.toContain(`>${title}<`);
    expect(render({ implemented: RULE_IDS, playerCount: 5 })).toContain(`>${title}<`);
  });

  it('目前已完成的規則（挑戰 #2 #3 #4）：大廳只出現「挑戰」，還沒有擴充', () => {
    const html = render();
    expect(html).toContain(t.roomSettings.groups.challenge);
    expect(html).not.toContain(t.roomSettings.groups.expansion);
    for (const id of ['lastStand', 'headcount', 'sunkIsland'] as const) {
      expect(html).toContain(`name="${id}"`);
    }
    for (const id of ['crowded', 'packed', 'dolphins', 'squid'] as const) {
      expect(html).not.toContain(`name="${id}"`);
    }
  });
});
