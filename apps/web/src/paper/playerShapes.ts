/**
 * 色弱友善的第二種辨識方式（擁有者 2026-12-13 選定「頭頂形狀」）：
 * 每個玩家顏色配一個固定的形狀。棋盤上的人物頭頂飄著這個形狀，介面裡色塊旁也畫同一個形狀。
 * 順序和 PLAYER_COLORS 一一對應：橘＝圓、藍＝三角、黃＝方、薄荷綠＝星、紫＝菱形、粉紅＝十字。
 */
import { ellipse, type Point } from './cut';

const polygon = (sides: number, radius: number, turn: number): Point[] =>
  Array.from({ length: sides }, (_, i): Point => {
    const angle = turn + (i / sides) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

const star = (radius: number): Point[] =>
  Array.from({ length: 10 }, (_, i): Point => {
    const angle = Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? radius : radius * 0.45;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  });

const plus = (radius: number): Point[] => {
  const t = radius * 0.38;
  return [
    [-t, radius],
    [t, radius],
    [t, t],
    [radius, t],
    [radius, -t],
    [t, -t],
    [t, -radius],
    [-t, -radius],
    [-t, -t],
    [-radius, -t],
    [-radius, t],
    [-t, t],
  ];
};

/** 以原點為中心、半徑約 radius 的輪廓（視覺大小大致相當） */
export const PLAYER_SHAPES: readonly ((radius: number) => Point[])[] = [
  (r) => ellipse(0, 0, r, r, 16),
  (r) => polygon(3, r * 1.2, Math.PI / 2),
  (r) => polygon(4, r * 1.25, Math.PI / 4),
  star,
  (r) => polygon(4, r * 1.3, Math.PI / 2),
  plus,
];

/** 形狀的中文名，給朗讀與說明用 */
export const SHAPE_NAMES = ['圓形', '三角形', '方形', '星形', '菱形', '十字'] as const;

/**
 * 頭頂形狀要不要畫（玩家可以在設定關掉）。這是「之後建出來的紙偶」要不要帶標誌：
 * 改了之後場景要重建外形（見 `boardScene.setShapeMarks`）。預設開。
 */
let marksOn = true;
export const marksEnabled = (): boolean => marksOn;
export const setMarksEnabled = (on: boolean): void => {
  marksOn = on;
};
