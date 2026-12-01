// Hall of champions records: hallOfFame/{year}_{game}. Anyone can read them; staff write them (firestore.rules).
// Without Firebase (local demo) they live in localStorage so the page still works.
import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase';
import { cleanHallRecord, hallId, hallProblem, HALL_GAMES, type HallGame, type HallRecord } from '../hallOfFame';

const LOCAL_KEY = 'ah.hallOfFame';
const localListeners = new Set<() => void>();
const readLocal = (): HallRecord[] => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch { return []; } };
const writeLocal = (records: HallRecord[]) => { localStorage.setItem(LOCAL_KEY, JSON.stringify(records)); localListeners.forEach(listener => listener()); };

function fromDoc(data: Record<string, unknown>): HallRecord | null {
  const game = data.game as HallGame;
  if (!HALL_GAMES.includes(game) || typeof data.year !== 'number' || typeof data.teamName !== 'string') return null;
  return {
    year: data.year, game, teamName: data.teamName,
    collegeCode: typeof data.collegeCode === 'string' ? data.collegeCode : undefined,
    runnerUp: typeof data.runnerUp === 'string' ? data.runnerUp : undefined,
    detail: typeof data.detail === 'string' ? data.detail : undefined,
    photo: typeof data.photo === 'string' ? data.photo : undefined,
  };
}

export function useHallRecords() {
  const [state, setState] = useState<{ records: HallRecord[]; loaded: boolean; failed: boolean }>(() =>
    isFirebaseConfigured ? { records: [], loaded: false, failed: false } : { records: readLocal(), loaded: true, failed: false });
  useEffect(() => {
    if (!isFirebaseConfigured) {
      const sync = () => setState({ records: readLocal(), loaded: true, failed: false });
      localListeners.add(sync);
      return () => { localListeners.delete(sync); };
    }
    return onSnapshot(collection(db, 'hallOfFame'),
      snapshot => setState({ records: snapshot.docs.map(entry => fromDoc(entry.data())).filter((entry): entry is HallRecord => !!entry), loaded: true, failed: false }),
      () => setState(prior => ({ ...prior, loaded: true, failed: true })));
  }, []);
  return state;
}

export async function saveHallRecord(record: HallRecord) {
  const problem = hallProblem(record);
  if (problem) throw new Error(problem);
  const clean = cleanHallRecord(record);
  const id = hallId(clean.year, clean.game);
  if (!isFirebaseConfigured) { writeLocal([...readLocal().filter(entry => hallId(entry.year, entry.game) !== id), clean]); return; }
  await setDoc(doc(db, 'hallOfFame', id), { ...clean, updatedAt: serverTimestamp() });
}

export async function deleteHallRecord(year: number, game: HallGame) {
  const id = hallId(year, game);
  if (!isFirebaseConfigured) { writeLocal(readLocal().filter(entry => hallId(entry.year, entry.game) !== id)); return; }
  await deleteDoc(doc(db, 'hallOfFame', id));
}
