/**
 * 開發者模式（單人離線）：翻板塊時先挑「背面是什麼」，只剩背面對得上的板塊可以點。
 * 背面是隱藏資訊，只有開發者房間才拿得到（`RoomState.devBacks`），一般房間這裡都不會被用到。
 */
import { TILE_KINDS, type Action, type CellKey, type TileKind } from '@sti/rules';

export type DevBacks = Readonly<Record<CellKey, TileKind>>;

/** 目前能沉的板塊，依背面種類統計（依 TILE_KINDS 的順序；沒有可沉的板塊就是空的） */
export function backChoices(
  actions: readonly Action[],
  backs: DevBacks | undefined,
): { readonly kind: TileKind; readonly count: number }[] {
  if (!backs) return [];
  const counts = new Map<TileKind, number>();
  for (const action of actions) {
    if (action.type !== 'sinkTile') continue;
    const kind = backs[action.cell];
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return TILE_KINDS.flatMap((kind) => {
    const count = counts.get(kind);
    return count ? [{ kind, count }] : [];
  });
}

/** 選了背面之後，只留下背面相符的「沉板塊」動作；其他動作原樣保留 */
export function onlyBack(
  actions: readonly Action[],
  backs: DevBacks | undefined,
  kind: TileKind | null,
): readonly Action[] {
  if (!backs || kind === null) return actions;
  return actions.filter((action) => action.type !== 'sinkTile' || backs[action.cell] === kind);
}
