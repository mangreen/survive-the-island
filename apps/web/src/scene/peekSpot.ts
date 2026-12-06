/** 探頭的海豚停在哪：同一格的後方（離鏡頭遠的那側），不擋到被選的人 */
interface Point2 {
  readonly x: number;
  readonly z: number;
}

/** 六角格後方空間夠寬的範圍：往後最多這麼遠（格寬 2，尖角在 ±1.155） */
const BACK = 0.52;
const BACK_LIMIT = 0.6;
/** 離人物至少要退開這麼遠 */
const CLEAR = 0.5;
/** 左右離開人物那側一點，露出人 */
const SIDE = 0.25;

/** 離 point 最近的格子中心；找不到（離所有格子都遠）就回傳 null */
export function nearestCenter(point: Point2, centers: readonly Point2[]): Point2 | null {
  let best: Point2 | null = null;
  let bestDistance = 1.3;
  for (const center of centers) {
    const distance = Math.hypot(center.x - point.x, center.z - point.z);
    if (distance < bestDistance) [best, bestDistance] = [center, distance];
  }
  return best;
}

export function peekSpot(
  person: Point2,
  center: Point2 | null,
): { x: number; z: number; face: 1 | -1 } {
  // 不在格子裡（例如營地）：就貼著人物後方
  const home = center ?? person;
  const side = person.x >= home.x ? -1 : 1;
  const x = home.x + side * SIDE;
  const z = Math.max(home.z - BACK_LIMIT, Math.min(home.z - BACK, person.z - CLEAR));
  // 臉朝著人物
  return { x, z, face: person.x >= x ? 1 : -1 };
}
