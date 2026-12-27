/** 一個座位看得到的畫面資料換成要畫的盤面。 */
import type { CellKey, PlayerView } from '@sti/rules';
import type { Hex } from '../board/atlantis';
import type { BoardLayout, LayoutExplorer } from './layout';

export function toHex(cell: CellKey): Hex {
  const [c, r] = cell.split(',').map(Number) as [number, number];
  return { c, r };
}

export function viewLayout(view: PlayerView): BoardLayout {
  const boatIndex = new Map(view.boats.map((boat, i) => [boat.id, i]));
  const boats = view.boats.map((boat) => toHex(boat.cell));
  const explorers: LayoutExplorer[] = [];
  const rescued: { player: number; isle: number; id: number }[] = [];
  for (const { id, color, at } of view.explorers) {
    if (at.kind === 'tile' || at.kind === 'sea') {
      explorers.push({ id, hex: toHex(at.cell), player: color, onTile: at.kind === 'tile' });
    } else if (at.kind === 'boat') {
      const boat = boatIndex.get(at.boat)!;
      explorers.push({ id, hex: boats[boat]!, player: color, onTile: false, boat });
    } else if (at.kind === 'safe') {
      rescued.push({ player: color, isle: at.isle, id });
    }
  }
  const cells = (pieces: PlayerView['boats']) => pieces.map((piece) => toHex(piece.cell));
  return {
    tiles: view.tiles.map((tile) => ({ hex: toHex(tile.cell), terrain: tile.terrain })),
    explorers,
    boats,
    serpents: cells(view.serpents),
    sharks: cells(view.sharks),
    whales: cells(view.whales),
    ...(view.squids === undefined ? {} : { squids: cells(view.squids) }),
    dolphins: view.dolphins.map(({ id, cell, protects }) =>
      protects === undefined ? { id, hex: toHex(cell) } : { id, hex: toHex(cell), protects },
    ),
    ids: {
      boats: view.boats.map((piece) => piece.id),
      serpents: view.serpents.map((piece) => piece.id),
      sharks: view.sharks.map((piece) => piece.id),
      whales: view.whales.map((piece) => piece.id),
      ...(view.squids === undefined ? {} : { squids: view.squids.map((piece) => piece.id) }),
    },
    rescued,
  };
}
