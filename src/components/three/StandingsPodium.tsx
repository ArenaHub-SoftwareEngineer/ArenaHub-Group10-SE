import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette } from './useStageGate';
import type { StandingsPodiumStageProps } from './StandingsPodiumStage';

const StandingsPodiumStage = lazy(() => import('./StandingsPodiumStage'));

/**
 * The 3D podium above the standings table. Decorative: the table carries the same order in text, so it is hidden
 * from assistive technology and renders nothing without WebGL (the page shows a flat podium instead).
 */
export function StandingsPodium({ className = '', fallback = null, ...scene }: Omit<StandingsPodiumStageProps, 'still' | 'lite' | 'paused' | 'onReady' | 'brand'> & { className?: string; fallback?: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const [ready, setReady] = useState(false);
  return <div ref={host} className={`adp-stage ${className}${ready ? ' is-ready' : ''}${gate.enabled ? '' : ' is-flat'}`} aria-hidden="true">
    {gate.enabled ? <StageBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <StandingsPodiumStage {...scene} brand={palette.brand} still={gate.still} lite={gate.lite} paused={gate.paused} onReady={() => setReady(true)} />
      </Suspense>
    </StageBoundary> : fallback}
  </div>;
}
