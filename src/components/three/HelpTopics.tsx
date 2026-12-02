import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate, useStagePalette, type StagePalette } from './useStageGate';

const HelpTopicsStage = lazy(() => import('./HelpTopicsStage'));

export interface HelpTopicPart { id: string; label: string; count: number; tone: keyof StagePalette }

/**
 * Help topics as 3D tiles (HelpTopicsStage). Pointer-only: the topic chips beside it are the keyboard control for
 * the same choice, so the scene is hidden from assistive technology. Without WebGL nothing renders here.
 */
export function HelpTopics({ topics, selected, onSelect }: { topics: HelpTopicPart[]; selected: string; onSelect: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useStageGate(host);
  const palette = useStagePalette();
  const [ready, setReady] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  return <div ref={host} className={`hlp-stage${ready ? ' is-ready' : ''}`} aria-hidden="true">
    {gate.enabled && <StageBoundary fallback={null}>
      <Suspense fallback={null}>
        <HelpTopicsStage tiles={topics.map(topic => ({ id: topic.id, label: topic.label, count: topic.count, color: palette[topic.tone] }))}
          selected={selected} hovered={hovered} surface={palette.surface} text={palette.text} muted={palette.muted}
          still={gate.still} lite={gate.lite} paused={gate.paused} onHover={setHovered} onSelect={onSelect} onReady={() => setReady(true)} />
      </Suspense>
    </StageBoundary>}
  </div>;
}
