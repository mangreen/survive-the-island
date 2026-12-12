import type { Host } from '@sti/peerhost';
import type { SeatState } from '@sti/room';
import type { GameEvent } from '@sti/rules';
import type { OnlineGuest } from '../game/guestPort';
import type { GuestSaveCore } from '../game/guestSave';
import type { Session } from '../game/session';
import type { PeerRoutes } from './peerRoutes';
import type { LinkCause, RouteStore, ValueStore } from './route';

/** 開局後交給 App 的東西：`close` 負責收掉房間或連線 */
export interface OnlineGame {
  /** 客人這條連線現在走中繼還是直連（房主自己的那條不顯示） */
  readonly route?: RouteStore;
  /** 房主：每位客人的連線現在走直連還是中繼 */
  readonly peers?: PeerRoutes;
  /** 客人：斷線時知道多少原因（房主不在／連不上中繼） */
  readonly cause?: ValueStore<LinkCause>;
  /** 房主：自己到中繼的連線是不是斷了（斷了就是房主自己的網路，不是客人） */
  readonly relayDown?: ValueStore<boolean>;
  /** 房號：遊戲中顯示在玩家欄，讓斷線的人找得回來 */
  readonly code: string;
  readonly session: Session;
  /** 這一端的連線（名單與斷線都從這裡看） */
  readonly guest: OnlineGuest;
  /** 房主才有：離線的客人寬限到了要由房主決定（電腦代打或繼續等） */
  readonly host?: Pick<Host<SeatState, GameEvent>, 'takeOver' | 'keepWaiting'>;
  /** 客人：房主不見後這位客人接手成了新房主（換成這個遊戲；舊的連線已經收掉） */
  readonly successor?: ValueStore<OnlineGame | null>;
  /** 房主：房主身分被別人接手了（換人）；有值時要降級成客人，用這份資料回到房間 */
  readonly demoted?: ValueStore<GuestSaveCore | null>;
  /** 這個房主是房主不見後接手的（遊戲畫面提示一次） */
  readonly promoted?: boolean;
  /** 這位客人是被換下來的舊房主（遊戲畫面說明一次） */
  readonly wasHost?: boolean;
  readonly close: () => void;
}
