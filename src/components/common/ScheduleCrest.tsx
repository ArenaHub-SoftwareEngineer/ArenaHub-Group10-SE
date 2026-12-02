import React, { type CSSProperties } from 'react';
import type { BracketDraft, Team } from '../../lib/types';
import { INSTITUTION_COLLEGES } from '../../lib/colleges';

const TBD_COLOR = '#5b5b66';

export interface CrestSide { name: string; monogram: string; color: string; logo?: string; known: boolean }

/** A team's crest: the logo the organizer uploaded, else the college code on its college colour. */
export function sideOf(team: Team | undefined, bracket: BracketDraft | undefined): CrestSide {
  if (!team || team.isBye) return { name: 'To be determined', monogram: '?', color: TBD_COLOR, known: false };
  const code = (team.collegeCode || '').trim().toUpperCase();
  const college = INSTITUTION_COLLEGES.find(c => c.code.toUpperCase() === code);
  return {
    name: team.name, known: true,
    monogram: code || team.name.split(/\s+/).map(word => word[0]).join('').slice(0, 3).toUpperCase(),
    color: college?.color || '#ff6600', logo: bracket?.appearance?.teams?.[team.id]?.image,
  };
}

/** The flat crest used in lists and calendar cells. Decorative: the team name is always in text nearby or in a title. */
export function Crest({ side, size = 'sm' }: { side: CrestSide; size?: 'xs' | 'sm' | 'md' }) {
  return <span className={`sched-crest is-${size}${side.known ? '' : ' is-tbd'}`} style={{ '--crest': side.color } as CSSProperties} aria-hidden="true">
    {side.logo ? <img src={side.logo} alt="" loading="lazy" /> : <b>{side.monogram}</b>}
  </span>;
}
