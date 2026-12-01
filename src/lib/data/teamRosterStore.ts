/**
 * Staff writes from the admin Teams page: one team's players in one published tournament.
 * The public roster (IGN, role, photo) and the staff-only roster (full name, school email) change together in
 * one transaction. Viewers already listen to the public roster, so the new players show up without a reload.
 */
import { doc, getDoc, runTransaction, serverTimestamp, type Transaction } from 'firebase/firestore';
import { db } from '../firebase';
import type { Team } from '../types';
import { rowsFromRosters, splitRoster, type RosterRow } from '../teamRoster';
import { newPersonId, studentKey } from '../playerHistory';
import { assertDocSize, type PrivateRosterDoc, type PublicRosterTeam, type RosterDoc } from './tournamentDocs';
import { privateRosterRef, rosterRef } from './tournamentStore';

export async function readPrivateRoster(tournamentId: string): Promise<PrivateRosterDoc> {
  const snapshot = await getDoc(privateRosterRef(tournamentId));
  return snapshot.exists() ? snapshot.data() as PrivateRosterDoc : { teams: {} };
}

/** Staff-only: student ID -> the random public id used to link that student's rosters across seasons. */
const personRef = (key: string) => doc(db, 'people', key);

/**
 * Looks up (or gives out) the public id for each student ID. All reads happen here, before the caller's writes,
 * as Firestore transactions require; call `commit` once the caller has done its own reads.
 */
async function resolvePeople(tx: Transaction, studentIds: (string | undefined)[]) {
  const ids = new Map<string, string>();
  const created: [string, string][] = [];
  for (const key of new Set(studentIds.map(studentKey).filter(Boolean))) {
    const snapshot = await tx.get(personRef(key));
    const existing = snapshot.exists() ? String(snapshot.data().personId || '') : '';
    const id = existing || newPersonId();
    if (!existing) created.push([key, id]);
    ids.set(key, id);
  }
  return {
    idFor: (studentId?: string) => ids.get(studentKey(studentId)),
    commit: () => { for (const [key, personId] of created) tx.set(personRef(key), { personId, updatedAt: serverTimestamp() }); },
  };
}

/** Saves one team's players. Players with a student ID get their public history id. Returns the rows as saved. */
export async function saveTeamRoster(tournamentId: string, team: Pick<Team, 'id' | 'name' | 'collegeId' | 'collegeCode' | 'gameId' | 'gameMode'>, rows: RosterRow[]): Promise<RosterRow[]> {
  let saved = rows;
  await runTransaction(db, async tx => {
    const snapshot = await tx.get(rosterRef(tournamentId));
    const people = await resolvePeople(tx, rows.map(row => row.studentId));
    saved = rows.map(row => {
      const { personId: _old, ...rest } = row;
      const personId = people.idFor(row.studentId);
      return personId ? { ...rest, personId } : rest;
    });
    const { publicPlayers, privatePlayers } = splitRoster(saved);
    const entry: PublicRosterTeam = JSON.parse(JSON.stringify({
      id: team.id, name: team.name, collegeId: team.collegeId || '', collegeCode: team.collegeCode || '', gameId: team.gameId || '',
      gameMode: team.gameMode, players: publicPlayers,
    }));
    const teams = snapshot.exists() ? (snapshot.data() as RosterDoc).teams || [] : [];
    const next: RosterDoc = { teams: teams.some(t => t.id === team.id) ? teams.map(t => t.id === team.id ? entry : t) : [...teams, entry] };
    assertDocSize(next, 'This game’s rosters');
    people.commit();
    tx.set(rosterRef(tournamentId), next);
    tx.set(privateRosterRef(tournamentId), { teams: { [team.id]: { teamName: team.name, collegeCode: team.collegeCode || '', players: privatePlayers } } }, { merge: true });
  });
  return saved;
}

/**
 * Staff backfill: gives every rostered player with a student ID their public history id, in each listed tournament
 * (published and past). Rosters saved from now on are linked as they are saved.
 */
export async function linkPlayerHistory(tournamentIds: string[]): Promise<{ players: number; events: number }> {
  const students = new Set<string>();
  let events = 0;
  for (const tournamentId of tournamentIds) {
    const changed = await runTransaction(db, async tx => {
      const publicSnap = await tx.get(rosterRef(tournamentId));
      const privateSnap = await tx.get(privateRosterRef(tournamentId));
      if (!publicSnap.exists() || !privateSnap.exists()) return false;
      const roster = publicSnap.data() as RosterDoc;
      const secret = privateSnap.data() as PrivateRosterDoc;
      const pairs = (roster.teams || []).map(team => ({ team, rows: rowsFromRosters(team.players || [], secret.teams?.[team.id]?.players) }));
      const people = await resolvePeople(tx, pairs.flatMap(pair => pair.rows.map(row => row.studentId)));
      let dirty = false;
      const teams = pairs.map(({ team, rows }) => ({
        ...team,
        players: (team.players || []).map((player, index) => {
          const row = rows[index];
          const personId = people.idFor(row?.studentId);
          if (personId) students.add(studentKey(row!.studentId));
          if (!personId || player.personId === personId) return player;
          dirty = true;
          return { ...player, personId };
        }),
      }));
      if (!dirty) return false;
      people.commit();
      tx.set(rosterRef(tournamentId), { teams });
      return true;
    });
    if (changed) events++;
  }
  return { players: students.size, events };
}

/** Keeps the roster documents' copy of a team name in step after a rename. Missing entries are left alone. */
export async function renameRosterTeam(tournamentId: string, teamId: string, name: string): Promise<void> {
  await runTransaction(db, async tx => {
    const publicSnap = await tx.get(rosterRef(tournamentId));
    const privateSnap = await tx.get(privateRosterRef(tournamentId));
    if (publicSnap.exists()) {
      const teams = (publicSnap.data() as RosterDoc).teams || [];
      if (teams.some(t => t.id === teamId)) tx.set(rosterRef(tournamentId), { teams: teams.map(t => t.id === teamId ? { ...t, name } : t) });
    }
    if (privateSnap.exists() && (privateSnap.data() as { teams?: Record<string, unknown> }).teams?.[teamId]) {
      tx.set(privateRosterRef(tournamentId), { teams: { [teamId]: { teamName: name } } }, { merge: true });
    }
  });
}
