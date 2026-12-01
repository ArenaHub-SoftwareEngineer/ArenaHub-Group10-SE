import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate } from './useStageGate';
import type { StudioPreviewStageProps } from './StudioPreviewStage';

const StudioPreviewStage = lazy(() => import('./StudioPreviewStage'));

/**
 * Bracket Studio's 3D preview of a bracket or a Battle Royale lobby. Decorative: the cards beside it carry the
 * same choice in text, so it is hidden from assistive technology and renders nothing without WebGL.
 */
export function StudioPreview(props: Omit<StudioPreviewStageProps, 'still' | 'lite' | 'paused' | 'onReady'> & { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const [ready, setReady] = useState(false);
  const { className = '', ...scene } = props;
  return <div ref={host} className={`adp-stage ${className}${ready ? ' is-ready' : ''}`} aria-hidden="true">
    {gate.enabled && <StageBoundary fallback={null}>
      <Suspense fallback={null}>
        <StudioPreviewStage {...scene} still={gate.still} lite={gate.lite} paused={gate.paused} onReady={() => setReady(true)} />
      </Suspense>
    </StageBoundary>}
  </div>;
}
