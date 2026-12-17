import { describe, expect, it } from 'vitest';
import { isCorrectAnswer, normalize } from './matching';
import type { Question } from './types';

const geo: Question = {
  id: 'geo-test',
  category: 'Geografie',
  difficulty: 1,
  question: 'Wat is de hoofdstad van Australië?',
  answers: ['Canberra'],
};

const history: Question = {
  id: 'ges-test',
  category: 'Geschiedenis',
  difficulty: 1,
  question: 'In welk jaar begon de Tweede Wereldoorlog?',
  answers: ['1939', '1 september 1939'],
};

const art: Question = {
  id: 'kun-test',
  category: 'Kunst',
  difficulty: 2,
  question: 'Welk museum?',
  answers: ['Vrede van Münster', 'Münster'],
};

describe('normalize', () => {
  it('strips accents, casing and punctuation', () => {
    expect(normalize('  De  Canbérra! ')).toBe('de canberra');
    expect(normalize('Münster')).toBe('munster');
    expect(normalize("Ain't No Mountain")).toBe('aint no mountain');
  });
});

describe('isCorrectAnswer', () => {
  it('accepts capitals and surrounding words', () => {
    expect(isCorrectAnswer(geo, 'canberra')).toBe(true);
    expect(isCorrectAnswer(geo, 'Canberra, Australië')).toBe(true);
    expect(isCorrectAnswer(geo, 'De hoofdstad is Canberra')).toBe(true);
  });

  it('accepts any listed alternative', () => {
    expect(isCorrectAnswer(history, '1939')).toBe(true);
    expect(isCorrectAnswer(history, '1 september 1939')).toBe(true);
    expect(isCorrectAnswer(art, 'munster')).toBe(true);
  });

  it('allows a single typo in longer answers', () => {
    expect(isCorrectAnswer(geo, 'Canbera')).toBe(true);
    expect(isCorrectAnswer(history, '1938')).toBe(false);
  });

  it('rejects wrong or empty answers', () => {
    expect(isCorrectAnswer(geo, 'Sydney')).toBe(false);
    expect(isCorrectAnswer(geo, '')).toBe(false);
    expect(isCorrectAnswer(geo, '   ')).toBe(false);
  });

  it('does not accept another name that merely contains the answer', () => {
    const luther: Question = {
      id: 'ges-luther',
      category: 'Geschiedenis',
      difficulty: 2,
      question: 'Wie spijkerde in 1517 zijn 95 stellingen aan de deur in Wittenberg?',
      answers: ['Maarten Luther', 'Luther'],
    };
    expect(isCorrectAnswer(luther, 'Luther')).toBe(true);
    expect(isCorrectAnswer(luther, 'Maarten Luther')).toBe(true);
    expect(isCorrectAnswer(luther, 'Martin Luther King')).toBe(false);

    const elbe: Question = {
      id: 'geo-elbe',
      category: 'Geografie',
      difficulty: 3,
      question: 'Welke rivier stroomt door Hamburg?',
      answers: ['Elbe'],
    };
    expect(isCorrectAnswer(elbe, 'Elbe')).toBe(true);
    expect(isCorrectAnswer(elbe, 'Steven Spielberg')).toBe(false);
  });

  it('does not allow a typo in a number or date', () => {
    const bastille: Question = {
      id: 'act-bastille',
      category: 'Actualiteit',
      difficulty: 2,
      question: 'Welke datum is de nationale feestdag van Frankrijk?',
      answers: ['14 juli'],
    };
    expect(isCorrectAnswer(bastille, '14 juli')).toBe(true);
    expect(isCorrectAnswer(bastille, '4 juli')).toBe(false);
  });

  it('accepts the number written as een or één', () => {
    const moons: Question = {
      id: 'wet-moons',
      category: 'Wetenschap',
      difficulty: 1,
      question: 'Hoeveel manen heeft de aarde?',
      answers: ['1', 'één', 'een'],
    };
    expect(isCorrectAnswer(moons, 'een')).toBe(true);
    expect(isCorrectAnswer(moons, 'één')).toBe(true);
    expect(isCorrectAnswer(moons, '1')).toBe(true);
  });
});
