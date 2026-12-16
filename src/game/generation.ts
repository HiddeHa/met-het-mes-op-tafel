import { CATEGORIES, deckQuestions } from './engine';
import { normalize } from './matching';
import { makeRng, shuffle } from './rng';
import type { Category, Difficulty, Question } from './types';

/**
 * The seam between an LLM and the game: a generator returns untrusted JSON,
 * `prepareGeneratedPool` turns it into a pool the reducer can play. Nothing in
 * here touches game rules; the pool is shuffled by `startGame` like a bank deck.
 */

const MAX_TOPICS = 4;
const MIN_GENERATED_QUESTIONS = 4;
/** Extra questions so a tie shootout never runs dry inside the same round. */
const GENERATED_POOL_SPARE = 4;
const MAX_TOPIC_LENGTH = 60;
const MIN_QUESTION_LENGTH = 12;
const MAX_QUESTION_LENGTH = 160;
const MAX_ANSWERS = 5;
const MAX_PRIMARY_ANSWER_WORDS = 6;
const NEAR_DUPLICATE_OVERLAP = 0.8;

const CLASSIC_CATEGORIES: Category[] = CATEGORIES.filter(
  (category) => category !== 'Memes',
);

export interface QuestionPoolRequest {
  topics: string[];
  count: number;
}

/** Returns untrusted JSON: an array or `{ questions: [...] }`. */
export type QuestionPoolGenerator = (request: QuestionPoolRequest) => Promise<unknown>;

interface PoolStats {
  generated: number;
  rejected: number;
  duplicates: number;
  toppedUp: number;
  fallback: boolean;
}

interface GeneratedPool {
  pool: Question[];
  stats: PoolStats;
}

interface PoolOptions {
  rounds: number;
  seed: number;
}

function clampRounds(rounds: number): number {
  return Math.min(9, Math.max(3, Math.round(rounds)));
}

export function poolTarget(rounds: number): number {
  return clampRounds(rounds) * 4 + GENERATED_POOL_SPARE;
}

export function normalizeTopics(topics: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of topics) {
    const topic = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_TOPIC_LENGTH);
    const key = normalize(topic);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(topic);
    if (result.length === MAX_TOPICS) break;
  }
  return result;
}

function candidatesFrom(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const questions = (raw as { questions?: unknown }).questions;
    if (Array.isArray(questions)) return questions;
  }
  return [];
}

function tokenSet(value: string): Set<string> {
  return new Set(normalize(value).split(' ').filter((token) => token.length > 2));
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size < 4 || b.size < 4) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared += 1;
  }
  return shared / (a.size + b.size - shared);
}

/** Returns a clean question, or the reason it was rejected. */
function validateQuestion(value: unknown): Question | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'not an object';
  const record = value as Record<string, unknown>;

  const id = typeof record.id === 'string' ? record.id.trim().toLowerCase() : '';
  if (!/^gen-[a-z0-9][a-z0-9-]{0,58}$/.test(id)) {
    return 'id must be "gen-" followed by letters, digits or dashes';
  }

  const category = record.category;
  if (
    typeof category !== 'string' ||
    !CLASSIC_CATEGORIES.includes(category as Category)
  ) {
    return 'category is not one of the classic categories';
  }

  const difficulty = record.difficulty;
  if (difficulty !== 1 && difficulty !== 2 && difficulty !== 3) {
    return 'difficulty must be 1, 2 or 3';
  }

  const question =
    typeof record.question === 'string'
      ? record.question.trim().replace(/\s+/g, ' ')
      : '';
  if (question.length < MIN_QUESTION_LENGTH || question.length > MAX_QUESTION_LENGTH) {
    return `question must be ${MIN_QUESTION_LENGTH}-${MAX_QUESTION_LENGTH} characters`;
  }
  if (!question.endsWith('?')) return 'question must end with a question mark';

  if (!Array.isArray(record.answers)) return 'answers must be an array';
  const answers: string[] = [];
  for (const entry of record.answers) {
    if (typeof entry !== 'string') return 'answers must be strings';
    const answer = entry.trim().replace(/\s+/g, ' ');
    if (!answer || answer.length > 60) return 'answers must be 1-60 characters';
    const key = normalize(answer);
    if (!key) return 'answers must contain letters or digits';
    if (!answers.some((existing) => normalize(existing) === key)) answers.push(answer);
  }
  if (!answers.length || answers.length > MAX_ANSWERS) {
    return `answers must hold 1-${MAX_ANSWERS} entries`;
  }
  if (answers[0].split(' ').length > MAX_PRIMARY_ANSWER_WORDS) {
    return `primary answer must be at most ${MAX_PRIMARY_ANSWER_WORDS} words`;
  }

  const normalizedQuestion = ` ${normalize(question)} `;
  for (const answer of answers) {
    const token = normalize(answer);
    if (token.length >= 4 && normalizedQuestion.includes(` ${token} `)) {
      return 'answer appears in the question';
    }
  }

  return {
    id,
    category: category as Category,
    difficulty: difficulty as Difficulty,
    question,
    answers,
  };
}

function dedupe(
  candidates: Question[],
  bank: Question[],
): { kept: Question[]; duplicates: number } {
  const bankIds = new Set(bank.map((question) => question.id));
  const bankTexts = new Set(bank.map((question) => normalize(question.question)));
  const bankTokens = bank.map((question) => tokenSet(question.question));

  const kept: Question[] = [];
  const keptIds = new Set<string>();
  const keptTexts = new Set<string>();
  const keptTokens: Set<string>[] = [];
  let duplicates = 0;

  for (const question of candidates) {
    const text = normalize(question.question);
    const tokens = tokenSet(question.question);
    if (
      keptIds.has(question.id) ||
      bankIds.has(question.id) ||
      keptTexts.has(text) ||
      bankTexts.has(text)
    ) {
      duplicates += 1;
      continue;
    }
    if (bankTokens.some((bankTokensFor) => overlap(tokens, bankTokensFor) >= NEAR_DUPLICATE_OVERLAP)) {
      duplicates += 1;
      continue;
    }
    if (keptTokens.some((keptFor) => overlap(tokens, keptFor) >= NEAR_DUPLICATE_OVERLAP)) {
      duplicates += 1;
      continue;
    }
    kept.push(question);
    keptIds.add(question.id);
    keptTexts.add(text);
    keptTokens.push(tokens);
  }

  return { kept, duplicates };
}

function classicFallback(seed: number, target: number): Question[] {
  return shuffle(makeRng(seed, 'pool'), deckQuestions('classic')).slice(0, target);
}

/**
 * Validates raw model output, drops anything that duplicates the bank (exactly,
 * by id, or by near-identical wording), and tops the pool up from the classic
 * bank. Falls back to the bank entirely when fewer than four usable questions
 * survive.
 */
function prepareGeneratedPool(
  raw: unknown,
  options: PoolOptions,
): { pool: Question[]; stats: PoolStats } {
  const target = poolTarget(options.rounds);
  const bank = deckQuestions('classic');
  const candidates = candidatesFrom(raw);

  let rejected = 0;
  const valid: Question[] = [];
  for (const candidate of candidates) {
    const result = validateQuestion(candidate);
    if (typeof result === 'string') rejected += 1;
    else valid.push(result);
  }

  const { kept, duplicates } = dedupe(valid, bank);
  const baseStats = { rejected, duplicates };

  if (kept.length < MIN_GENERATED_QUESTIONS) {
    return {
      pool: classicFallback(options.seed, target),
      stats: { ...baseStats, generated: 0, toppedUp: 0, fallback: true },
    };
  }

  const needed = Math.max(0, target - kept.length);
  const keptTexts = new Set(kept.map((question) => normalize(question.question)));
  const seenCategories = new Set(kept.map((question) => question.category));
  const spare = shuffle(makeRng(options.seed, 'pool-bank'), bank).filter(
    (question) => !keptTexts.has(normalize(question.question)),
  );
  const freshCategories = spare.filter((question) => !seenCategories.has(question.category));
  const otherCategories = spare.filter((question) => seenCategories.has(question.category));
  const topUp = [...freshCategories, ...otherCategories].slice(0, needed);

  return {
    pool: [...kept, ...topUp],
    stats: {
      ...baseStats,
      generated: kept.length,
      toppedUp: topUp.length,
      fallback: false,
    },
  };
}

/**
 * The whole pre-game flow: ask the generator, then validate and top up. A
 * failing or empty generator is a normal outcome, not an error: the table just
 * plays the classic bank.
 */
export async function generateQuestionPool(
  generator: QuestionPoolGenerator,
  options: PoolOptions & { topics: string[] },
): Promise<GeneratedPool> {
  const topics = normalizeTopics(options.topics);
  const count = poolTarget(options.rounds);

  let raw: unknown = [];
  if (topics.length) {
    try {
      raw = await generator({ topics, count });
    } catch {
      raw = [];
    }
  }

  return prepareGeneratedPool(raw, options);
}

export function buildGenerationPrompt(topics: string[], count: number): string {
  return `Je bent quizmaster voor het Nederlandse tv-spel "Met het Mes op Tafel".
Schrijf ${count} triviavragen over deze onderwerpen, ongeveer gelijk verdeeld:
${topics.map((topic, index) => `${index + 1}. ${topic}`).join('\n')}

Eisen:
- Elke vraag is één korte, zelfstandige vraag in het Nederlands, eindigend op een vraagteken.
- Het antwoord staat nooit in de vraag.
- Het antwoord is één tot drie woorden; getallen in cijfers.
- "answers" bevat 1 tot 3 geaccepteerde antwoorden, het meest gangbare eerst; bij personen ook de achternaam alleen.
- "category" is exact één van: ${CLASSIC_CATEGORIES.join(', ')}.
- "difficulty" is 1 (makkelijk), 2 (gemiddeld) of 3 (moeilijk); meng ze.
- "id" is "gen-" plus een korte slug plus een nummer, bijvoorbeeld "gen-geschiedenis-1".
- Geen vraag die lijkt op een bestaande quizvraag of op een andere vraag in deze set.
- Feitelijk correct en eenduidig. Vermijd onderwerpen die snel veranderen.

Antwoord met alleen JSON, zonder uitleg of codeblok:
{"questions":[{"id":"...","category":"...","difficulty":1,"question":"...","answers":["..."]}]}`;
}
