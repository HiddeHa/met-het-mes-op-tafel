import { describe, expect, it } from 'vitest';
import { CATEGORIES, QUESTIONS, deckQuestions } from './engine';
import { createInitialState, gameReducer } from './machine';
import { isCorrectAnswer, normalize } from './matching';
import { pickRoundQuestions } from './engine';

const CATEGORY_NAMES = new Set<string>(CATEGORIES);

describe('question bank audit', () => {
  it('gives every question a valid shape in Dutch and a question mark', () => {
    for (const question of QUESTIONS) {
      expect(question.id).toMatch(/^(ges|muz|geo|kun|act|wet|spo|tv|pop|int|bnl|mem)-\d+$/);
      expect(CATEGORY_NAMES.has(question.category), question.id).toBe(true);
      expect([1, 2, 3]).toContain(question.difficulty);
      expect(question.question.trim().endsWith('?'), question.id).toBe(true);
      expect(question.question.length, question.id).toBeGreaterThanOrEqual(12);
      expect(question.question.length, question.id).toBeLessThanOrEqual(160);
      expect(question.answers.length, question.id).toBeGreaterThanOrEqual(1);
      expect(question.answers.length, question.id).toBeLessThanOrEqual(5);
      for (const answer of question.answers) {
        expect(answer.trim(), question.id).not.toBe('');
        expect(answer.length, question.id).toBeLessThanOrEqual(60);
      }
    }
  });

  it('accepts every listed answer for its own question', () => {
    for (const question of QUESTIONS) {
      for (const answer of question.answers) {
        expect(isCorrectAnswer(question, answer), `${question.id}: ${answer}`).toBe(true);
      }
    }
  });

  it('does not accept an unrelated question answer as correct', () => {
    const primaryAnswers = [
      ...new Set(QUESTIONS.map((question) => question.answers[0])),
    ].map((answer) => ({ answer, key: normalize(answer), words: new Set(normalize(answer).split(' ')) }));
    for (const question of QUESTIONS) {
      const own = new Set(question.answers.map(normalize));
      const ownKeys = question.answers.map(normalize);
      for (const other of primaryAnswers) {
        if (own.has(other.key)) continue;
        // Only pairs that could collide are worth checking: shared words, or
        // one answer's text sits inside the other's (substring or typo near).
        const sharesWord = [...other.words].some((word) =>
          ownKeys.some((key) => key.split(' ').includes(word)),
        );
        const overlapsText = ownKeys.some(
          (key) =>
            key.length >= 4 &&
            other.key.length >= 4 &&
            (key.includes(other.key) || other.key.includes(key)),
        );
        if (!sharesWord && !overlapsText) continue;
        expect(
          isCorrectAnswer(question, other.answer),
          `${question.id} accepts "${other.answer}"`,
        ).toBe(false);
      }
    }
  });

  it('never gives the answer away in the question text', () => {
    for (const question of QUESTIONS) {
      const text = ` ${normalize(question.question)} `;
      for (const answer of question.answers) {
        const token = normalize(answer);
        if (token.length < 4) continue;
        expect(
          text.includes(` ${token} `),
          `${question.id}: "${answer}" appears in the question`,
        ).toBe(false);
      }
    }
  });

  it('spreads difficulty across the bank', () => {
    const counts = [1, 2, 3].map(
      (difficulty) =>
        QUESTIONS.filter((question) => question.difficulty === difficulty).length,
    );
    for (const count of counts) expect(count).toBeGreaterThanOrEqual(100);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(500);
  });

  it('can serve every one of the 500 questions through the normal shuffle', () => {
    for (const deck of ['classic', 'memes'] as const) {
      const expected = deckQuestions(deck);
      const served = new Set<string>();
      const categoriesPerRound: string[][] = [];
      let seed = 0;

      while (served.size < expected.length && seed < 400) {
        seed += 1;
        const state = gameReducer(createInitialState(), {
          type: 'startGame',
          config: {
            mode: 'local',
            names: ['Ada', 'Bram', 'Cleo'],
            rounds: 9,
            seed,
            deck,
          },
        });
        const used: string[] = [];
        const rounds = deck === 'memes' ? 7 : 9;
        for (let round = 0; round < rounds; round++) {
          const picked = pickRoundQuestions(state.pool, used, 4);
          expect(picked).toHaveLength(4);
          const ids = picked.map((question) => question.id);
          for (const id of ids) {
            expect(used).not.toContain(id);
            served.add(id);
          }
          used.push(...ids);
          categoriesPerRound.push(picked.map((question) => question.category));
          if (deck === 'classic') {
            expect(new Set(picked.map((question) => question.category)).size).toBe(4);
          } else {
            expect(picked.every((question) => question.category === 'Memes')).toBe(true);
          }
        }
      }

      expect(served.size, `${deck} questions served`).toBe(expected.length);
      for (const question of expected) {
        expect(served.has(question.id), `${deck}: ${question.id} never served`).toBe(true);
      }
    }
  });

  it('picks the classic categories fairly across many games', () => {
    const counts = new Map<string, number>();
    for (const category of CATEGORIES.filter((name) => name !== 'Memes')) {
      counts.set(category, 0);
    }
    let total = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const state = gameReducer(createInitialState(), {
        type: 'startGame',
        config: {
          mode: 'local',
          names: ['Ada', 'Bram', 'Cleo'],
          rounds: 9,
          seed,
          deck: 'classic',
        },
      });
      const used: string[] = [];
      for (let round = 0; round < 9; round++) {
        for (const question of pickRoundQuestions(state.pool, used, 4)) {
          used.push(question.id);
          counts.set(question.category, (counts.get(question.category) ?? 0) + 1);
          total += 1;
        }
      }
    }
    const expected = total / counts.size;
    for (const [category, count] of counts) {
      expect(count, category).toBeGreaterThan(expected * 0.75);
      expect(count, category).toBeLessThan(expected * 1.25);
    }
  });
});

