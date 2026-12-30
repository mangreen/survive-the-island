/** 本遊戲自己的配色：低彩度的海面襯托暖色紙片。奶油色代替白、深棕代替黑。 */
export const PALETTE = {
  ink: '#3a2a20',
  cream: '#f4ead2',
  sea: '#478290',
  seaDeep: '#376e7f',
  seaLight: '#79aeb1',
  seaFoam: '#cfe2d6',
  gridLine: '#d7e6da',
  sand: '#e9cd8c',
  sandLight: '#f3dfa8',
  sandDark: '#cfa964',
  grass: '#8fa850',
  /** 草地邊緣被踩黃的那一層，讓草坪和沙地之間有過渡 */
  grassDry: '#c1bb6b',
  leaf: '#79a24f',
  leafDark: '#527a41',
  trunk: '#8a5a3a',
  rock: '#a89482',
  rockLight: '#c3b19c',
  rockShade: '#8f7c6e',
  rockDark: '#6f5f57',
  /** 船身與棧橋的木頭：深一點的褐色，才不會和橘色人物混在一起 */
  wood: '#8a5230',
  woodDark: '#5b3620',
  // 生物顏色所有版本統一：海蛇紅、鯊魚綠、鯨魚藍、怪獸紫（怪獸模型到 Island 版才做）
  serpent: '#a22a3a',
  // 每種生物配一個鮮豔的重點色，只做點綴：背鰭和水柱是白底彩線，鯊魚是皮膚反光
  finWhite: '#fbf6ea',
  serpentStripe: '#f5142c',
  serpentEye: '#f4ead2',
  // 綠色身體、深一點的背鰭、灰白肚子：像真鯊魚上深下淺，又認得出是綠色生物
  shark: '#6fa652',
  sharkBack: '#4a7d52',
  sharkFin: '#4d7f56',
  sharkFinDark: '#2f5a40',
  sharkBelly: '#aebfb6',
  sharkSheen: '#8cf56a',
  sharkMouth: '#8c2b33',
  // 怪獸：紫色身體、深紫背板、淡紫肚子（Island 版新增）
  kaiju: '#7b4aa8',
  kaijuPlate: '#4a2a72',
  kaijuBelly: '#d2b5e6',
  kaijuEye: '#ffd23f',
  whale: '#2b46a5',
  whaleBelly: '#e8ece9',
  whalePleat: '#a9bccb',
  whaleFlipper: '#22398a',
  whaleFlipperDark: '#13275e',
  whaleFlipperSheen: '#3452b8',
  whaleStripe: '#0a7cff',
  belly: '#e6e0cf',
  // 海豚是來幫忙的：明亮的天青灰，和深藍的鯨魚、綠色的鯊魚分得開
  dolphin: '#a9dcf2',
  dolphinBelly: '#f1f6f2',
  blush: '#f4a3a0',
  skin: '#f0c9a0',
  // 火山：一層層由深到淺的焦褐岩紙，岩漿用紅橘黃三層
  volcanoRock: '#5d4038',
  volcanoRockLight: '#7a5547',
  lava: '#d92d12',
  smoke: '#b3a8a0',
  smokeLight: '#ddd4c9',
  // 大漩渦由外到內越來越深
  whirlOuter: '#3a7a8a',
  whirlMiddle: '#2b6174',
  whirlCore: '#1c4555',
  flame: '#ec4519',
  flameCore: '#ffd23f',
} as const;

/** 六位玩家的紙色：橘、亮藍、檸檬黃、亮薄荷綠、亮紫、粉紅。另外靠棋子底座形狀區分的做法留到 M6。 */
export const PLAYER_COLORS = [
  '#ff9500',
  '#3f95ff',
  '#fff200',
  '#33f0b0',
  '#b25ce0',
  '#ff9cd2',
] as const;
