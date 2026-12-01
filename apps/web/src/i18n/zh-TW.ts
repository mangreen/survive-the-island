import type { RoomSettingId, RoomSettingValue } from '../room-settings/options';

interface OptionText {
  label: string;
  /** 一句話：選了之後會怎樣 */
  effect: string;
}

type RoomSettingText = {
  [K in RoomSettingId]: {
    title: string;
    options: Record<RoomSettingValue<K>, OptionText>;
  };
};

const creatureNames = { serpent: '海蛇', shark: '鯊魚', whale: '鯨魚' } as const;

const roomSettings: RoomSettingText = {
  tileBacks: {
    title: '板塊背面內容',
    options: {
      bounded: { label: '限制內隨機', effect: '每局重新分配，熟手也猜不到。' },
      classic: { label: '原版固定', effect: '各地形內容同原版，只洗位置。' },
    },
  },
  creatures: {
    title: '誰移動生物',
    options: {
      player: { label: '玩家控制', effect: '輪到的人選一隻移動，可不動。' },
      nature: { label: '自然模式', effect: '電腦移動，較常攻擊領先者。' },
    },
  },
  sinking: {
    title: '誰決定沉哪塊',
    options: {
      player: { label: '玩家選擇', effect: '輪到的人挑一塊沉，可用來卡人。' },
      nature: { label: '自然模式', effect: '電腦隨機挑，減少針對玩家。' },
    },
  },
  colors: {
    title: '2 人配色',
    options: {
      one: { label: '各一色', effect: '每人 10 個人物，比較快上手。' },
      two: { label: '各兩色', effect: '每人 20 個人物，場面更熱鬧。' },
    },
  },
};

export const zhTW = {
  appTitle: '絕命島求生',
  prototype: {
    subtitle: '效能原型：量效能、看美術風格。棋子是示範擺法。',
    back: '回開局畫面',
    stageLabel: '3D 棋盤，拖曳平移、滾輪或雙指縮放',
    quality: '畫質',
    qualities: { high: '高', medium: '中', low: '低' },
    load: '棋子數',
    loads: { start: '開局', full: '滿載' },
    grid: '格線座標',
    motion: '動畫',
    resetView: '重設視角',
    measure: '量測效能',
    close: '關閉',
    liveFps: 'FPS',
    liveLow: '最慢 1%',
    drawCalls: 'draw calls',
    triangles: '三角形',
    gridLegend: '橘：島嶼 40 格　綠：安全島上岸格　白圈：海蛇起點',
    webglError: '這個瀏覽器無法啟動 3D 畫面（WebGL）。',
    benchmark: {
      title: '效能量測',
      running: (done: number, total: number) =>
        `量測中 ${done}/${total}，約需 30 秒。請讓這個分頁保持在最上層。`,
      hidden: '量測中斷：分頁被切到背景，結果不準。請重新量測。',
      aborted: '量測已取消。',
      failed: '量測失敗，請重新整理後再試。',
      done: '量測完成。把下面整段文字貼給我就可以。',
      copy: '複製結果',
      copied: '已複製',
      copyFailed: '無法自動複製，請手動選取文字。',
    },
  },
  setup: {
    subtitle: '地圖正在下沉，把你的人送上四角的安全島。',
    opponents: '電腦對手',
    opponentsHelp: '含你共 2 到 6 人；人越多，船和地越搶手。',
    opponentCount: (count: number) => `${count} 個`,
    start: '開始遊戲',
    startHelp: '你是第一位玩家，其他座位由電腦操作。目前離開後不會保存進度。',
    prototype: '效能量測',
  },
  game: {
    pause: '暫停',
    resume: '繼續',
    fast: '加快',
    resetView: '重設視角',
    leave: '離開',
    restart: '重玩',
    restartAsk: '要重新開一局嗎？',
    restartHelp: '設定不變、重新洗牌；這局不會保存。',
    restartYes: '重新開始',
    restartNo: '繼續這局',
    players: '玩家',
    computer: (n: number) => `電腦 ${n}`,
    actions: '你的操作',
    waitingFor: (name: string) => `等${name}行動…`,
    prompts: {
      placeExplorers: (total: number) =>
        `還有 ${total} 個要放：選分值，點綠框板塊，再確認。放下後看不到分值。`,
      placeBoats: '點一個綠框海格，再按確認放船。',
      play: '可以打手牌：選一張牌，再點綠框的棋子和目的地。',
      playNothing: '你手上的牌現在都不能打（點牌看原因）。按「繼續」開始移動。',
      move: '移動：點綠框的人物或船，再點目的地。格子上的數字是要花的步數。',
      sink: '點一塊綠框板塊沉掉。順序是沙灘、森林、山，靠海的優先。',
      roll: '擲生物骰，決定哪一種生物可以移動。',
      creature: (die: string) => `選一隻${die}移動，也可以不移動。`,
      creatureNature: '這局的生物由電腦移動。',
      sinkNature: '這局沉哪一塊由電腦決定。',
      defend: (die: string) => `${die}要攻擊紅框那一格。要用防禦板塊趕走牠嗎？`,
      defendNoTile: (die: string) => `${die}要攻擊紅框那一格。你沒有能用的防禦板塊。`,
      board: '船坐不下所有人，選誰上船。',
    },
    yourHand: '你的手牌',
    cardChosen: (name: string, effect: string) => `${name}：${effect}點綠框的棋子。`,
    noCards: '沒有手牌',
    cardStatus: {
      usable: '現在可以打。',
      sharkDefense: '防禦牌：鯊魚要攻擊你時，才會問你要不要用。',
      whaleDefense: '防禦牌：鯨魚要攻擊你時，才會問你要不要用。',
      notNow: '只能在你的回合一開始打。',
      noSwimmer: '現在用不了：你沒有能游動的泳者。',
      noBoat: '現在用不了：沒有由你控制、又開得動的船。',
      noDive: '現在用不了：場上沒有可以移動的那種生物。',
    },
    cards: {
      sharkDefense: { label: '鯊魚防禦', effect: '趕走一條正要攻擊你的鯊魚。' },
      whaleDefense: { label: '鯨魚防禦', effect: '趕走一隻正要撞你的船的鯨魚。' },
      dolphin: { label: '海豚', effect: '你的一個泳者游最多 3 格。' },
      boatMove: { label: '船移動', effect: '你控制的一艘船走最多 3 格。' },
      serpentDive: { label: '海蛇潛行', effect: '把一條海蛇移到任一個空海格。' },
      sharkDive: { label: '鯊魚潛行', effect: '把一隻鯊魚移到任一個空海格。' },
      whaleDive: { label: '鯨魚潛行', effect: '把一隻鯨魚移到任一個空海格。' },
    },
    buttons: {
      skipPlay: '不打牌',
      carryOn: '繼續',
      endMove: '結束移動',
      rollDie: '擲骰',
      skipCreature: '不移動生物',
      creatureRandom: '讓電腦移動生物',
      sinkRandom: '讓電腦沉一塊',
      defend: '使用防禦',
      declineDefense: '不防禦',
      noTile: '知道了',
    },
    confirm: {
      place: '確認放這裡',
      walk: '確認走過去',
      swim: '確認游過去',
      board: '確認上船',
      rescue: '確認上安全島',
      sail: '確認開過去',
      sink: '確認沉掉',
      creature: '確認移過去',
    },
    confirmSteps: (label: string, steps: number) => `${label}（${steps} 步）`,
    stepCost: (steps: number) => `走 ${steps} 步`,
    subjects: {
      value: (value: number, left: number) => `分值 ${value}・剩 ${left}`,
      explorer: (n: number, place: string) => `人物 ${n}（${place}）`,
      explorerBrief: (n: number) => `人物 ${n}`,
      boat: (n: number, crew: number) => `船 ${n}（${crew} 人）`,
      creature: (name: string, n: number) => `${name} ${n}`,
    },
    places: { beach: '沙灘', forest: '森林', mountain: '山', sea: '海中', boat: '船上' },
    safeTarget: '目標：安全島',
    previousTarget: '上一個目標',
    nextTarget: '下一個目標',
    targetCount: (at: number, total: number) =>
      at > 0 ? `目標 ${at}／${total}` : `有 ${total} 個位置可選`,
    cancel: '取消選擇',
    close: '取消',
    chooser: '這一格要選哪一個？',
    menuTitle: '要在這裡做什麼？',
    switchTo: '改選 ',
    decisions: '現在可以按的按鈕',
    pickFromList: (n: number) => `用清單選棋子（${n}）`,
    boarders: (names: string) => `上船：${names}`,
    you: '你',
    rescued: (n: number) => `上岸 ${n}`,
    hand: (n: number) => `手牌 ${n}`,
    waiting: (n: number) => `未放 ${n}`,
    tilesLeft: (beach: number, forest: number, mountain: number) =>
      `剩下的地形：沙灘 ${beach}、森林 ${forest}、山 ${mountain}`,
    creatures: creatureNames,
    showBoard: '看棋盤',
    showResult: '看結果',
    show: {
      rolling: (name: string) => `${name}擲生物骰…`,
      rolled: (name: string, die: string) => `${name}擲出${die}！`,
      wasted: (die: string) => `場上沒有${die}，換下一位。`,
      dolphin: (name: string) => `${name}打出海豚牌！`,
      whirlpool: (name: string) => `${name}沉掉的板塊翻出「大漩渦」！`,
      volcano: (name: string) => `${name}沉掉的板塊翻出「火山爆發」！`,
      volcanoResult: (name: string) => `${name}沉掉板塊時翻出火山爆發。`,
      watchingDie: '擲骰中…',
      watching: '看看發生什麼事…',
    },
    status: {
      placeExplorers: (name: string) => `${name}：放置人物`,
      placeBoats: (name: string) => `${name}：放置船`,
      play: (name: string) => `${name}：可以先打出手牌`,
      move: (name: string, moves: number) => `${name}：移動，剩 ${moves} 步`,
      sink: (name: string) => `${name}：沉掉一塊地形`,
      roll: (name: string) => `${name}：擲生物骰`,
      creature: (name: string, die: string) => `${name}：擲到${die}，可以移動一隻`,
      defend: (name: string, die: string) => `${name}：決定要不要防禦${die}`,
      board: (name: string) => `${name}：決定誰上船`,
      over: '火山爆發，遊戲結束',
    },
    winners: (names: string) => `勝利：${names}`,
    standing: (name: string, score: number, rescued: number) =>
      `${name}：${score} 分（上岸 ${rescued} 人）`,
  },
  roomSettings: {
    heading: '房間設定',
    intro: '房主開局前設定；不確定就用預設。',
    defaultTag: '預設',
    ...roomSettings,
  },
} as const;
