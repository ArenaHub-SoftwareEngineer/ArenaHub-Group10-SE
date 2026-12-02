import type { BracketDraft } from './types';

export function publicationGameKey({ gameName, gameId }: Pick<BracketDraft, 'gameName' | 'gameId'>): string {
  const name = gameName.trim().toLowerCase();
  if (gameId === 'game-mlbb' || /^(mobile legends(?::? bang bang)?|mlbb)$/.test(name)) return 'game-mlbb';
  if (gameId === 'game-dota2' || /^dota[ -]?2$/.test(name)) return 'game-dota2';
  if (gameId === 'game-codm-mp' || /^(codm|call of duty:? mobile) multiplayer$/.test(name)) return 'game-codm-mp';
  if (gameId === 'game-codm-br' || /^(codm|call of duty:? mobile) battle royale$/.test(name)) return 'game-codm-br';
  return name;
}

// One fixed order for every list of events, so editing a bracket never moves it to the front.
export const GAME_ORDER = ['game-mlbb', 'game-dota2', 'game-codm-mp', 'game-codm-br'];

export function sortByGameOrder<T extends Pick<BracketDraft, 'gameName' | 'gameId' | 'title'>>(items: T[]): T[] {
  const rank = (item: T) => {
    const index = GAME_ORDER.indexOf(publicationGameKey(item));
    return index === -1 ? GAME_ORDER.length : index;
  };
  return [...items].sort((a, b) => rank(a) - rank(b) || (a.title || '').localeCompare(b.title || ''));
}

export function replacePublishedBracket(
  published: BracketDraft[],
  previous: BracketDraft[],
  next: BracketDraft,
) {
  const key = publicationGameKey(next);
  if (published.some(bracket => bracket.id === next.id && publicationGameKey(bracket) !== key)) {
    throw new Error('This bracket is already published under another game. Create a separate bracket for this game.');
  }
  const outgoing = published.find(bracket => publicationGameKey(bracket) === key);
  return {
    published: [...published.filter(bracket => publicationGameKey(bracket) !== key), next],
    previous: outgoing
      ? [...previous.filter(bracket => publicationGameKey(bracket) !== key), outgoing]
      : previous.filter(bracket => publicationGameKey(bracket) !== key),
  };
}

/**
 * One published event per game: the most recently updated one (then the higher revision).
 * Publishing swaps the current event for a game in one transaction, but a listener can briefly hold both the new
 * event and the one it replaced; without this, spectators would see the same game twice for a moment.
 */
export function onePerGame<T>(items: readonly T[], key: (item: T) => string, updated: (item: T) => number, revision: (item: T) => number = () => 0): T[] {
  const best = new Map<string, T>();
  for (const item of items) {
    const k = key(item), seen = best.get(k);
    if (!seen || updated(item) > updated(seen) || (updated(item) === updated(seen) && revision(item) > revision(seen))) best.set(k, item);
  }
  return items.filter(item => best.get(key(item)) === item);
}
