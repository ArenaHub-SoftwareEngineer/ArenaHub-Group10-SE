import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette } from './useStageGate';

const FairPlayFilmStage = lazy(() => import('./FairPlayFilmStage'));

/**
 * The fair play check as a 3D motion film. The page drives `chapter` and writes the captions; this only draws.
 * Without WebGL (or with data saver) it renders `fallback`, a flat version of the same chapter.
 */
export function FairPlayFilm({ chapter, className = '', fallback = null }: { chapter: number; className?: string; fallback?: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const [ready, setReady] = useState(false);
  return <div ref={host} className={`adp-stage ${className}${ready ? ' is-ready' : ''}${gate.enabled ? '' : ' is-flat'}`} aria-hidden="true">
    {gate.enabled ? <StageBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <FairPlayFilmStage chapter={chapter} brand={palette.brand} pass={palette.success} still={gate.still} lite={gate.lite} paused={gate.paused} onReady={() => setReady(true)} />
      </Suspense>
    </StageBoundary> : fallback}
  </div>;
}
