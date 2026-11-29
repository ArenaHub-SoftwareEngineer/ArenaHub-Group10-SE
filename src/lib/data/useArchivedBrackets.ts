import { useEffect, useState } from 'react';
import type { BracketDraft } from '../types';
import { isFirebaseConfigured } from '../firebase';
import { watchArchivedTournaments } from './tournamentStore';

/** Past events (archived brackets), loaded only while a page that needs them is open. Local (offline) mode has none. */
export function useArchivedBrackets() {
  const [state, setState] = useState<{ brackets: BracketDraft[]; loaded: boolean; failed: boolean }>(
    { brackets: [], loaded: !isFirebaseConfigured, failed: false });
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return watchArchivedTournaments(
      items => setState({ brackets: items.map(item => item.bracket), loaded: true, failed: false }),
      () => setState(prior => ({ ...prior, loaded: true, failed: true })),
    );
  }, []);
  return state;
}
