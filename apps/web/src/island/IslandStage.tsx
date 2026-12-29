import { useEffect, useRef } from 'react';
import type { RenderStats } from '../scene/boardScene';
import { createIslandScene, type IslandScene } from './scene';

interface IslandStageProps {
  /** 場景建立與銷毀時通知外層 */
  readonly onScene: (scene: IslandScene | null) => void;
  readonly onStats: (stats: RenderStats) => void;
  readonly onError: () => void;
  readonly label: string;
}

export function IslandStage({ onScene, onStats, onError, label }: IslandStageProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    // canvas 隨 effect 建立與移除，避免重用已釋放的 WebGL context
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', label);
    container.appendChild(canvas);
    let scene: IslandScene | null = null;
    try {
      scene = createIslandScene(canvas, onStats);
      onScene(scene);
    } catch (error) {
      console.error(error);
      onError();
    }
    return () => {
      onScene(null);
      scene?.dispose();
      canvas.remove();
    };
  }, [onScene, onStats, onError, label]);

  return <div className="stage-canvas" ref={host} />;
}
