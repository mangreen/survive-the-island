// 遊戲介面（輪替制遊戲套件用）
export type { GameInstance, HostedGame, SeatKind, StepResult } from './game';

// 連線抽象
export { loopbackPair, type Link } from './link';

// 連線層：身分、憑證、接回、版本（遊戲無關，訊息內容不透明）
export {
  createHub,
  createPeerClient,
  type DenyReason,
  type FromHub,
  type Hub,
  type HubOptions,
  type PeerClient,
  type PeerClientOptions,
  type PeerId,
  type PeerStatus,
  type ToHub,
} from './session';

// 輪替制遊戲套件：房主與客人
export {
  createGuest,
  type Guest,
  type GuestOptions,
  type GuestState,
  type GuestStatus,
  type SubmitResult,
} from './guest';
export { createHost, type Host, type HostOptions, type Timers } from './host';
export { KIT_VERSION, type KitToGuest, type KitToHost } from './protocol';
