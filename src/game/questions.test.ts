import { describe, expect, it } from 'vitest';

import { CATEGORIES, QUESTIONS, deckQuestions } from './engine';

const CLASSIC_CATEGORIES = CATEGORIES.filter((category) => category !== 'Memes');
const CLASSIC_QUESTIONS = deckQuestions('classic');

describe('question bank', () => {
  it('gives every question a unique id', () => {
    const ids = QUESTIONS.map((question) => question.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every classic category at forty questions', () => {
    const counts = Object.fromEntries(
      CLASSIC_CATEGORIES.map((category) => [
        category,
        CLASSIC_QUESTIONS.filter((question) => question.category === category).length,
      ]),
    );
    expect(counts).toEqual(
      Object.fromEntries(CLASSIC_CATEGORIES.map((category) => [category, 40])),
    );
  });

  it('holds five hundred questions in total', () => {
    expect(QUESTIONS).toHaveLength(500);
    expect(CLASSIC_QUESTIONS).toHaveLength(440);
    expect(deckQuestions('memes')).toHaveLength(60);
  });

  it('asks no question twice', () => {
    const texts = QUESTIONS.map((question) => question.question.trim().toLowerCase());
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('gives every question at least one non-empty answer', () => {
    const withoutAnswer = QUESTIONS.filter(
      (question) =>
        question.answers.length === 0 ||
        question.answers.some((answer) => !answer.trim()),
    ).map((question) => question.id);
    expect(withoutAnswer).toEqual([]);
  });
});
