import type { Action } from '@sti/rules';
import { createRoom, type RoomSetup } from '@sti/room';
import { describe, expect, it } from 'vitest';
import { boardChoices, NOTHING, settleSelection, tapCell } from './choices';
import { buttonLabel, promptText } from './labels';

/** 烏賊的每一步，操作介面都要接得上：能選、有字、不崩潰（M8 實機回報的兩個 bug） */
const setupOf = (
  squid: 'add' | 'replace',
  strength: 'standard' | 'mild',
  dolphins: boolean,
  a: number,
) =>
  ({
    settings: {
      playerCount: 4,
      tileBacks: 'bounded',
      creatures: 'player',
      sinking: 'player',
      explorersPerPlayer: 10,
      rules: {
        squid,
        ...(strength === 'mild' ? { squidStrength: 'mild' } : {}),
        ...(dolphins ? { dolphins: true } : {}),
      },
    },
    seed: [3, 7, 9, a],
    botSeed: a,
    seats: ['human', 'bot', 'bot', 'bot'],
  }) as unknown as RoomSetup;

describe('烏賊的操作介面', () => {
  const combos = [
    ['add', 'standard', true],
    ['replace', 'mild', false],
    ['replace', 'standard', false],
  ] as const;

  for (const [squid, strength, dolphins] of combos) {
    it(`整局電腦打到底：${squid}／${strength}／海豚${dolphins ? '開' : '關'}`, () => {
      let placed = 0;
      for (let a = 1; a <= 6; a++) {
        const room = createRoom(setupOf(squid, strength, dolphins, a));
        for (let i = 0; i < 700; i++) {
          const actor = room.actor();
          if (actor === null) break;
          const view = room.view(actor);
          const actions = room.actions(actor);
          const board = boardChoices(view, actions, NOTHING, room.routes(actor));
          expect(promptText(view, actions)).not.toBe('');
          for (const action of board.buttons) {
            expect(
              buttonLabel(view, action, () => 'x', { canDefend: true, canPlay: true }),
            ).toBeTruthy();
          }
          // 烏賊原地攻擊（有得吃時，擲骰或潛水骰都一樣）：是獨立按鈕，不是點自己所在的格；
          // 選到那隻烏賊時一定看得到
          const stays = actions.filter(
            (x) =>
              (x.type === 'moveCreature' && x.squid && x.path.length === 0) ||
              (x.type === 'diveMove' && x.piece.kind === 'squid' && x.path.length === 0),
          );
          for (const stay of stays) {
            const id =
              stay.type === 'diveMove'
                ? (stay.piece as { id: number }).id
                : (stay as { creature: number }).creature;
            const picked = boardChoices(
              view,
              actions,
              { tool: null, subject: `squid:${id}`, target: null },
              room.routes(actor),
            );
            expect(picked.buttons).toContain(stay);
            expect(picked.targets).not.toContain(picked.selected?.cell);
            expect(
              buttonLabel(view, stay, () => 'x', { canDefend: true, canPlay: true }),
            ).toContain('不移動，直接攻擊');
          }
          // 海豚改保護的按鈕只在選到那隻海豚時出現
          for (const swap of actions.filter((x) => x.type === 'diveSwitch')) {
            const dolphin = `dolphin:${swap.dolphin}`;
            for (const subject of board.subjects) {
              const picked = boardChoices(
                view,
                actions,
                { tool: null, subject: subject.key, target: null },
                room.routes(actor),
              );
              expect(picked.buttons.includes(swap)).toBe(subject.key === dolphin);
            }
          }
          // 放烏賊、選被吃的人物：一定要有格子可點，點兩次就送出該動作
          const special = actions.filter((x) => x.type === 'placeSquid' || x.type === 'squidEat');
          if (special.length > 0) {
            expect(board.buttons.filter((x) => (special as readonly Action[]).includes(x))).toEqual(
              [],
            );
            // 側欄清單的按鈕也一樣：選到人物就直接是紅框（有唯一的位置時），不停在黃框
            if (special.some((x) => x.type === 'squidEat')) {
              const first = boardChoices(view, actions, NOTHING, room.routes(actor));
              for (const subject of first.subjects.filter((x) => x.kind !== 'cell')) {
                const listed = settleSelection(
                  view,
                  actions,
                  { tool: null, subject: subject.key, target: null },
                  room.routes(actor),
                );
                const shown = boardChoices(view, actions, listed, room.routes(actor));
                if (shown.targets.length === 1) expect(listed.target).not.toBeNull();
              }
            }
            // 一直點同一格（沒有目標就先點棋子所在的格）：最多四下一定要送出
            let selection = NOTHING;
            let sent = false;
            for (let tap = 0; tap < 4 && !sent; tap++) {
              const now = boardChoices(view, actions, selection, room.routes(actor));
              const cell = now.targets[0] ?? now.subjects[0]?.cell;
              expect(cell).toBeTruthy();
              const result = tapCell(now, selection, cell!);
              if (result.kind === 'submit')
                sent = (special as readonly Action[]).includes(result.move.action);
              else if (result.kind === 'select')
                selection = settleSelection(view, actions, result.selection, room.routes(actor));
              else
                selection = settleSelection(
                  view,
                  actions,
                  { ...selection, subject: result.subjects[0]!.key },
                  room.routes(actor),
                );
              // 烏賊吃人：第一下點到人物就直接是紅框確認，不停在黃框
              if (tap === 0 && special.some((x) => x.type === 'squidEat') && !sent) {
                expect(selection.subject).not.toBeNull();
                expect(selection.target).not.toBeNull();
              }
            }
            expect(sent).toBe(true);
            if (special.some((x) => x.type === 'placeSquid')) placed++;
          }
          const result = room.seats[actor] === 'bot' ? room.stepBot() : room.autoStep();
          if (!result?.ok) break;
        }
      }
      expect(placed).toBeGreaterThan(0);
    }, 30_000);
  }
});
