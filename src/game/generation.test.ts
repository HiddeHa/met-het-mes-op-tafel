import { describe, expect, it } from 'vitest';

import { CATEGORIES, deckQuestions } from './engine';
import {
  generateQuestionPool,
  normalizeTopics,
  poolTarget,
  type QuestionPoolGenerator,
} from './generation';
import { createInitialState, gameReducer } from './machine';
import type { Difficulty, Question } from './types';

const CLASSIC_CATEGORIES = CATEGORIES.filter((category) => category !== 'Memes');
const CLASSIC_BANK = deckQuestions('classic');

const SUBJECTS = [
  'de Veluwe', 'de Waddenzee', 'de Maas', 'de Rijn', 'de Beemster',
  'de Afsluitdijk', 'de Hondsrug', 'de Biesbosch', 'de Zeeuwse stromen', 'de Achterhoek',
  'de Betuwe', 'de Kempen', 'de Peel', 'de Utrechtse Heuvelrug', 'de Loonse en Drunense Duinen',
  'de Brabantse Wal', 'de Weerribben', 'de Giethoornse plassen', 'de Friese meren', 'de Lauwerszee',
  'de Dollard', 'de Eems', 'de Schelde', 'de Waal', 'de Lek',
  'de IJssel', 'de Vecht', 'de Amstel', 'de Spaarne', 'de Regge',
  'de Nieuwe Waterweg', 'de Maasvlakte', 'de Markerwaard', 'de Flevopolder', 'de Noordoostpolder',
  'de Wieringermeer', 'de Beemsterringvaart', 'de Trekvaart', 'de Zuid-Willemsvaart', 'de Noordzee',
];

function stubQuestion(index: number, overrides: Partial<Question> = {}): Question {
  return {
    id: `gen-vraag-${index}`,
    category: CLASSIC_CATEGORIES[index % CLASSIC_CATEGORIES.length],
    difficulty: ((index % 3) + 1) as Difficulty,
    question: `Wat is kenmerkend voor ${SUBJECTS[index % SUBJECTS.length]}?`,
    answers: [`Antwoord ${index}`],
    ...overrides,
  };
}

function stubGenerator(questions: unknown[]): QuestionPoolGenerator {
  return async () => ({ questions });
}

function validQuestions(count: number, offset = 0): Question[] {
  return Array.from({ length: count }, (_, index) => stubQuestion(index + offset));
}

describe('generated question pools', () => {
  it('turns a stubbed generation into a full, playable pool', async () => {
    let requestedTopics: string[] = [];
    const generator: QuestionPoolGenerator = async ({ topics, count }) => {
      requestedTopics = topics;
      return { questions: validQuestions(count) };
    };

    const result = await generateQuestionPool(generator, {
      topics: [' geschiedenis ', 'GESCHIEDENIS', 'muziek'],
      rounds: 9,
      seed: 42,
    });

    expect(requestedTopics).toEqual(['geschiedenis', 'muziek']);
    expect(result.stats.fallback).toBe(false);
    expect(result.stats.generated).toBe(poolTarget(9));
    expect(result.pool).toHaveLength(poolTarget(9));
    expect(result.pool.every((question) => question.id.startsWith('gen-'))).toBe(true);
    expect(new Set(result.pool.map((question) => question.category)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(result.pool.map((question) => question.question)).size).toBe(result.pool.length);
  });

  it('rejects malformed items, leaks, bank copies and duplicates, then tops up', async () => {
    const bankCopy = CLASSIC_BANK.find((question) => question.question.length <= 160);
    expect(bankCopy).toBeDefined();

    const raw = [
      ...validQuestions(6),
      { id: 'gen-kapot', category: 'Muziek' },
      { ...stubQuestion(90), category: 'Memes' },
      { ...stubQuestion(91), question: 'Deze vraag eindigt niet goed' },
      { ...stubQuestion(92), answers: [] },
      {
        ...stubQuestion(93),
        question: 'In welk jaar vond de Slag bij Nieuwpoort plaats, in 1600?',
        answers: ['1600'],
      },
      { ...validQuestions(1)[0], id: 'gen-herhaling' },
      { ...bankCopy!, id: 'gen-bank-kopie' },
    ];

    const { pool, stats } = await generateQuestionPool(async () => raw, {
      topics: ['nederlandse geschiedenis'],
      rounds: 9,
      seed: 7,
    });

    expect(stats.fallback).toBe(false);
    expect(stats.generated).toBe(6);
    expect(stats.rejected).toBeGreaterThanOrEqual(4);
    expect(stats.duplicates).toBeGreaterThanOrEqual(1);
    expect(stats.toppedUp).toBeGreaterThan(0);
    expect(pool).toHaveLength(poolTarget(9));
    expect(pool.some((question) => question.question === bankCopy!.question)).toBe(false);
    expect(new Set(pool.map((question) => question.question)).size).toBe(pool.length);
  });

  it('falls back to the classic bank when the generator throws', async () => {
    const failing: QuestionPoolGenerator = async () => {
      throw new Error('provider down');
    };

    const result = await generateQuestionPool(failing, {
      topics: ['ruimtevaart'],
      rounds: 5,
      seed: 11,
    });

    expect(result.stats.fallback).toBe(true);
    expect(result.stats.generated).toBe(0);
    expect(result.pool).toHaveLength(poolTarget(5));
    expect(result.pool.every((question) => question.category !== 'Memes')).toBe(true);
    expect(result.pool.some((question) => question.id.startsWith('gen-'))).toBe(false);

    const again = await generateQuestionPool(failing, {
      topics: ['ruimtevaart'],
      rounds: 5,
      seed: 11,
    });
    expect(again.pool.map((question) => question.id)).toEqual(
      result.pool.map((question) => question.id),
    );
  });

  it('falls back when fewer than four usable questions survive', async () => {
    const { pool, stats } = await generateQuestionPool(
      async () => validQuestions(2),
      { topics: ['ruimtevaart'], rounds: 7, seed: 3 },
    );

    expect(stats.fallback).toBe(true);
    expect(stats.generated).toBe(0);
    expect(pool).toHaveLength(poolTarget(7));
    expect(pool.every((question) => CLASSIC_BANK.some((bankQuestion) => bankQuestion.id === question.id))).toBe(true);
  });

  it('caps and deduplicates topics without calling out for an empty list', async () => {
    expect(normalizeTopics([' a ', 'A', 'b', 'c', 'd', 'e'])).toHaveLength(4);

    let called = 0;
    const generator: QuestionPoolGenerator = async () => {
      called += 1;
      return { questions: validQuestions(40) };
    };
    const result = await generateQuestionPool(generator, { topics: ['  '], rounds: 5, seed: 1 });

    expect(called).toBe(0);
    expect(result.stats.fallback).toBe(true);
  });

  it('feeds the generated pool into the untouched reducer', async () => {
    const result = await generateQuestionPool(stubGenerator(validQuestions(40)), {
      topics: ['geschiedenis', 'muziek', 'geografie', 'ruimtevaart'],
      rounds: 9,
      seed: 1234,
    });

    const state = gameReducer(createInitialState(), {
      type: 'startGame',
      config: {
        mode: 'solo',
        names: ['Hidde'],
        rounds: 9,
        seed: 1234,
        pool: result.pool,
      },
    });

    expect(state.pool).toHaveLength(result.pool.length);
    expect(state.questions).toHaveLength(4);
    expect(new Set(state.questions.map((question) => question.category)).size).toBe(4);
    expect(state.questions.every((question) => question.id.startsWith('gen-'))).toBe(true);
    expect(state.usedQuestionIds).toHaveLength(4);
  });
});
