import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette } from './useStageGate';

const ArenaMindStage = lazy(() => import('./ArenaMindStage'));

export type MindState = 'idle' | 'typing' | 'thinking' | 'writing' | 'done';

/** 3D drawn by the processor instead of a graphics chip makes typing lag, so those devices keep the flat logo. */
let accelerated: boolean | undefined;
function hasGraphicsChip() {
  if (accelerated === undefined) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
      accelerated = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { accelerated = false; }
  }
  return accelerated;
}

/**
 * Arena AI as a 3D shield that shows what it is doing (ArenaMindStage). Decorative: the same state is always in the
 * text beside it. Without WebGL, or with data saver, the flat logo stays.
 */
export function ArenaMind({ state, size }: { state: MindState; size: 'hero' | 'dock' }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const [ready, setReady] = useState(false);
  return <div ref={host} className={`arena-mind is-${size}${ready ? ' is-ready' : ''}`} data-state={state} aria-hidden="true">
    <img src="/arenahub-logo.svg" alt="" />
    {gate.enabled && hasGraphicsChip() && <StageBoundary fallback={null}><Suspense fallback={null}>
      <ArenaMindStage state={state} still={gate.still} lite={gate.lite || size === 'dock'} paused={gate.paused || (size === 'dock' && state === 'idle')} brand={palette.brand} rest={palette.muted} onReady={() => setReady(true)} />
    </Suspense></StageBoundary>}
  </div>;
}
