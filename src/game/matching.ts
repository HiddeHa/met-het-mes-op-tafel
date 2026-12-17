import type { Question } from './types';

const ARTICLES = new Set(['de', 'het', 'een', 'the', 'a', 'an', 'van', 'der', 'den']);
/** Extra words a player may wrap around a correct answer without making it wrong. */
const CONTEXT_WORDS = new Set([
  'is',
  'zijn',
  'was',
  'waren',
  'wordt',
  'heet',
  'genaamd',
  'genoemd',
  'stad',
  'dorp',
  'land',
  'rivier',
  'provincie',
  'plaats',
  'eiland',
  'gebied',
  'jaar',
  'antwoord',
  'en',
  'of',
  'in',
  'op',
  'bij',
  'met',
  'voor',
  'aan',
  'om',
  'als',
  'dat',
  'die',
  'dit',
  'deze',
]);

export function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokens(value: string): string[] {
  const all = normalize(value).split(' ').filter((token) => token.length > 0);
  const withoutArticles = all.filter((token) => !ARTICLES.has(token));
  // A number written as "een"/"één" is the whole answer, not an article.
  return withoutArticles.length ? withoutArticles : all;
}

function questionTokens(question: string): Set<string> {
  return new Set(normalize(question).split(' ').filter((token) => token.length > 0));
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function allowedTypos(length: number): number {
  if (length >= 10) return 2;
  if (length >= 5) return 1;
  return 0;
}

/** Position where `phrase` appears as whole tokens in `words`, or -1. */
function phraseStart(words: string[], phrase: string[]): number {
  for (let start = 0; start + phrase.length <= words.length; start++) {
    if (phrase.every((token, index) => words[start + index] === token)) {
      return start;
    }
  }
  return -1;
}

function matchesOne(
  guess: string,
  accepted: string,
  context: Set<string>,
): boolean {
  const g = tokens(guess);
  const a = tokens(accepted);
  if (!g.length || !a.length) return false;

  const guessJoined = g.join(' ');
  const acceptedJoined = a.join(' ');
  if (guessJoined === acceptedJoined) return true;

  // The guess may contain extra words ("Canberra, Australië" or "De hoofdstad
  // is Canberra"). Only allow context that comes from the question or that is a
  // generic filler word, so another person's name ("Martin Luther King" for
  // "Luther") does not count as the right answer.
  if (acceptedJoined.length >= 4) {
    const start = phraseStart(g, a);
    if (start !== -1) {
      const extras = [
        ...g.slice(0, start),
        ...g.slice(start + a.length),
      ];
      const onlyContext = extras.every(
        (token) =>
          token.length <= 2 ||
          CONTEXT_WORDS.has(token) ||
          ARTICLES.has(token) ||
          context.has(token),
      );
      if (onlyContext) return true;
    }
  }

  // Minor typos on the accepted phrase. Numbers and dates must match exactly:
  // "4 juli" may never pass for "14 juli".
  if (!/\d/.test(acceptedJoined)) {
    const typoBudget = allowedTypos(acceptedJoined.length);
    if (typoBudget > 0) {
      if (levenshtein(guessJoined, acceptedJoined) <= typoBudget) return true;
      if (a.length === 1 && g.length === 1) {
        return levenshtein(g[0], a[0]) <= typoBudget;
      }
    }
  }

  return false;
}

export function isCorrectAnswer(question: Question, guess: string): boolean {
  const normalizedGuess = normalize(guess);
  if (!normalizedGuess) return false;
  const context = questionTokens(question.question);
  return question.answers.some((accepted) =>
    matchesOne(normalizedGuess, accepted, context),
  );
}
