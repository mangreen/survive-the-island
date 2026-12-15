import { t } from '../i18n';
import { usePerfStats } from './perfReadout';

/** 開了「效能顯示」才有東西：左上角的數字，點不到（不擋操作） */
export function PerfReadout() {
  const stats = usePerfStats();
  if (!stats) return null;
  const text = t.prototype;
  return (
    <dl className="live-stats" aria-label={t.game.perfGroup}>
      <div>
        <dt>{text.liveFps}</dt>
        <dd>{Math.round(stats.fps)}</dd>
      </div>
      <div>
        <dt>{text.liveLow}</dt>
        <dd>{Math.round(stats.lowFps)}</dd>
      </div>
      <div>
        <dt>{text.drawCalls}</dt>
        <dd>{stats.drawCalls}</dd>
      </div>
      <div>
        <dt>{text.triangles}</dt>
        <dd>{Math.round(stats.triangles / 1000)}k</dd>
      </div>
    </dl>
  );
}
