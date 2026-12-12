// 封存備份（ADR-0005）：加密鏈、輪替制的備份項目格式
export {
  BACKUP_CAP,
  chainLooksValid,
  createBackupWriter,
  generateBackupKey,
  generateClaimSecret,
  hashClaimSecret,
  openBackup,
  type BackupWriter,
  type BackupWriterOptions,
  type CryptoLike,
  type OpenBackupOptions,
  type OpenFailure,
  type OpenResult,
  type SealedItem,
} from './backup';
export { restoreTurnBackup, type TurnBackupItem } from './backup-kit';
export {
  createClaimPacer,
  startEscrow,
  takeOverRoom,
  type ClaimPacer,
  type TakeOverFailure,
  type TakeOverOptions,
  type TakeOverResult,
} from './takeover';

// 遊戲介面（輪替制遊戲套件用）
export type { GameInstance, HostedGame, SeatKind, StepResult } from './game';

// 連線抽象
export { loopbackPair, type Link } from './link';

// 測試用的網路模擬（虛擬時鐘、延遲／抖動／掉包／斷線）
export {
  manualClock,
  seededRandom,
  simulatedPair,
  type ManualClock,
  type NetworkConditions,
  type SimulatedControl,
  type SimulatedOptions,
} from './simulated';

// 背景升級成 WebRTC 直連（標記法無縫切換；RTCPeerConnection 由呼叫端包成 RtcPeer 傳入）
export {
  DEFAULT_UPGRADE_TIMEOUT_MS,
  upgradeLink,
  type DirectChannel,
  type RtcFactory,
  type RtcPeer,
  type Route,
  type UpgradedLink,
  type UpgradeOptions,
} from './upgrade';
export { simulatedRtc, type SimulatedRtc, type SimulatedRtcOptions } from './simulated-rtc';

// 經過中繼伺服器的連線（socket 由呼叫端傳入，peerhost 不依賴 socket 套件）
export {
  claimRelayRoom,
  escrowBackupKey,
  joinRelayRoom,
  KEEP_ROOM_DELAYS,
  keepRelayRoom,
  openRelayRoom,
  RELAY_EVENTS,
  resumeRelayRoom,
  type ClaimRelayResult,
  type GuestJoinAck,
  type HostCreateAck,
  type KeepRoomOptions,
  type OpenRelayResult,
  type RelayDeny,
  type RelayRoom,
  type SocketLike,
} from './relay';

// 連線層：身分、憑證、接回、版本（遊戲無關，訊息內容不透明）
export {
  createHub,
  createPeerClient,
  type DenyReason,
  type FromHub,
  type Hub,
  type SendOptions,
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
export {
  createHost,
  type Host,
  type HostOptions,
  type HostRestore,
  type HostSnapshot,
} from './host';

// 選項與預設值
export {
  DEFAULT_HEARTBEAT,
  DEFAULT_AWAY_GRACE_MS,
  DEFAULT_HOST_LIMITS,
  DEFAULT_MAX_BUFFERED,
  resolveHeartbeat,
  systemTimers,
  withDefaults,
  type HeartbeatOptions,
  type HeartbeatSetting,
  type HostLimits,
  type Timers,
} from './options';
export { KIT_VERSION, type AwaySeat, type KitToGuest, type KitToHost } from './protocol';
