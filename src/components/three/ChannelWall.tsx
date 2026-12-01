import React, { Suspense, lazy, useMemo, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette } from './useStageGate';
import type { Channel, ChannelColors } from './ChannelWallStage';

const ChannelWallStage = lazy(() => import('./ChannelWallStage'));
export type { Channel };

/**
 * The featured matches as a 3D carousel of screens (ChannelWallStage). Pointer-only and aria-hidden: the arrows, dots and
 * the "Watch" button beside it are the keyboard and screen reader controls. Without WebGL, a flat poster of the picked
 * channel shows instead.
 */
export function ChannelWall({ channels, active, onSelect }: { channels: Channel[]; active: number; onSelect: (index: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const colors = useMemo<ChannelColors>(() => ({ brand: palette.brand, live: palette.live, surface: palette.surface, floor: palette.floor, muted: palette.muted }), [palette]);
  const [ready, setReady] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const current = channels[active];

  return <div ref={host} className={`mc-wall${ready ? ' is-ready' : ''}`} aria-hidden="true">
    {current && <div className="mc-wall-flat">
      {current.image && <img src={current.image} alt="" />}
      <span className={`mc-wall-flat-badge${current.live ? ' is-live' : ''}`}>{current.live ? 'Live' : current.status}</span>
      <span className="mc-wall-flat-title"><small>{current.game}</small>{current.title}</span>
    </div>}
    {gate.enabled && channels.length > 0 && <div className="mc-wall-3d">
      <StageBoundary fallback={null}>
        <Suspense fallback={null}>
          <ChannelWallStage channels={channels} active={active} colors={colors} hovered={hovered} still={gate.still} lite={gate.lite} paused={gate.paused}
            onHover={setHovered} onSelect={onSelect} onReady={() => setReady(true)} />
        </Suspense>
      </StageBoundary>
    </div>}
  </div>;
}
