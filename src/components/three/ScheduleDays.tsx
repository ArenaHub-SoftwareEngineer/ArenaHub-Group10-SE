import React, { Suspense, lazy, useRef, useState } from 'react';
import { StageBoundary } from './ArenaHero';
import { useStageGate } from './useStageGate';
import type { DayColumn } from './ScheduleDaysStage';

const ScheduleDaysStage = lazy(() => import('./ScheduleDaysStage'));

export interface RibbonDay { key: string; weekday: string; date: string; count: number; columns: DayColumn[]; today?: boolean }

/**
 * The schedule's day picker: a 3D ribbon of the event days (ScheduleDaysStage) above one button per day.
 * The buttons are the real control (keyboard, screen readers); the scene is a pointer shortcut and a picture of
 * how busy each day is. Without WebGL the same towers show as flat bars inside the buttons.
 */
export function ScheduleDays({ days, selected, onSelect, slab, slabOn }: {
  days: RibbonDay[]; selected: string; onSelect: (key: string) => void; slab: string; slabOn: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  // The ribbon only exists inside the open pop-up, so it never pauses for being off screen: the phone sheet slides in
  // from below the fold, and an off-screen check taken at that moment would freeze the scene mid-animation.
  const gate = useStageGate(host);
  const [ready, setReady] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const index = days.findIndex(day => day.key === selected);
  const tallest = Math.max(1, ...days.flatMap(day => day.columns.map(column => column.count)));

  return <div ref={host} className={`sch-ribbon${ready ? ' is-ready' : ''}`} style={{ '--sch-days': days.length } as React.CSSProperties}>
    {gate.enabled && <div className="sch-ribbon-3d" aria-hidden="true">
      <StageBoundary fallback={null}>
        <Suspense fallback={null}>
          <ScheduleDaysStage days={days.map(day => ({ key: day.key, columns: day.columns }))} selected={index} slab={slab} slabOn={slabOn}
            still={gate.still} lite={gate.lite} paused={false} hovered={hovered} onHover={setHovered}
            onSelect={i => onSelect(days[i].key)} onReady={() => setReady(true)} />
        </Suspense>
      </StageBoundary>
    </div>}
    <div className="sch-days" role="group" aria-label="Pick a day">
      {days.map((day, i) => <button key={day.key} type="button" className={`sch-day${hovered === i ? ' is-hover' : ''}`} aria-pressed={day.key === selected}
        onClick={() => onSelect(day.key)} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
        <span className="sch-day-bars" aria-hidden="true">{day.columns.map((column, g) => <i key={g} style={{ height: `${(column.count / tallest) * 100}%`, background: column.color, opacity: column.dim ? 0.2 : 1 }} />)}</span>
        <span className="sch-day-week">{day.today ? 'Today' : day.weekday}</span>
        <strong>{day.date}</strong>
        <small>{day.count} {day.count === 1 ? 'match' : 'matches'}</small>
      </button>)}
    </div>
  </div>;
}
