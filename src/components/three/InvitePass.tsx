import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette } from './useStageGate';

const InvitePassStage = lazy(() => import('./InvitePassStage'));

/**
 * The guest invitation as a 3D pass (InvitePassStage) with a draining time ring. The plain QR image is always in the
 * page underneath: it shows until the scene's first frame, and stays when WebGL is off, so the QR can always be scanned.
 */
export function InvitePass({ image, code, progress, alt }: { image: string; code: string; progress: number; alt: string }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const [ready, setReady] = useState(false);
  return <div ref={host} className={`stg-pass${ready ? ' is-ready' : ''}`}>
    <img className="stg-pass-flat" width="224" height="224" src={image} alt={alt} />
    {gate.enabled && <StageBoundary fallback={null} onError={() => setReady(false)}>
      <Suspense fallback={null}>
        <InvitePassStage image={image} code={code} progress={progress} brand={palette.brand} surface={palette.surface} text={palette.text} muted={palette.muted}
          still={gate.still} lite={gate.lite} paused={gate.paused} onReady={() => setReady(true)} />
      </Suspense>
    </StageBoundary>}
  </div>;
}
