import { describe, expect, it } from 'vitest';
import {
  chooseBotAnswers,
  chooseBotShootoutAnswer,
  decideBotBet,
} from './ai';
import { createInitialState, gameReducer } from './machine';
import type { GameConfig, GameState } from './types';

function betSignature(state: GameState): string {
  return JSON.stringify({
    phase: state.phase,
    bidder: state.currentBidder,
    highest: state.highestBet,
    bets: state.players.map((player) => player.bet),
    folded: state.players.map((player) => player.folded),
  });
}

/** Humans in these games are perfect (seat p0) or answer everything wrong. */
function humanAnswers(state: GameState, playerId: string): string[] {
  if (playerId === 'p0') return state.questions.map((question) => question.answers[0]);
  return state.questions.map((_, index) => `totaal onjuist antwoord ${index + 1}`);
}

function playGame(config: GameConfig): GameState {
  let state = gameReducer(createInitialState(), { type: 'startGame', config });
  const roundsSeen: string[][] = [];
  let steps = 0;

  while (state.phase !== 'gameOver' && steps < 6000) {
    steps += 1;

    switch (state.phase) {
      case 'answering': {
        if (state.answerStage === 'preview') {
          roundsSeen.push(state.questions.map((question) => question.id));
          state = gameReducer(state, { type: 'beginAnswering' });
          break;
        }
        if (state.config?.simultaneous) {
          for (const player of state.players.filter((entry) => !entry.locked)) {
            state = gameReducer(state, {
              type: 'submitAnswers',
              answers: player.isBot
                ? chooseBotAnswers(state, player)
                : humanAnswers(state, player.id),
              playerId: player.id,
            });
          }
          break;
        }
        if (state.activeAnswerer === null) throw new Error('no active answerer');
        const player = state.players[state.activeAnswerer];
        const answers = player.isBot
          ? chooseBotAnswers(state, player)
          : humanAnswers(state, player.id);
        state = gameReducer(state, { type: 'submitAnswers', answers });
        break;
      }

      case 'answerReveal':
        state = gameReducer(state, { type: 'startBetting' });
        break;

      case 'blindBetting':
      case 'betting': {
        if (state.currentBidder === null) throw new Error('no bidder');
        const signature = betSignature(state);
        const index = state.currentBidder;
        const decision = decideBotBet(state, index);
        const isHuman = !state.players[index].isBot;
        // Humans stay in the hand: check when level, otherwise call.
        if (isHuman) {
          const player = state.players[index];
          if (player.bet >= state.highestBet) {
            state = gameReducer(state, { type: 'checkBet' });
          } else {
            state = gameReducer(state, { type: 'callBet' });
          }
          if (betSignature(state) === signature) {
            state = gameReducer(state, { type: 'foldBet' });
          }
          break;
        }
        if (decision.kind === 'bet') {
          state = gameReducer(state, {
            type: 'placeBet',
            amount: decision.amount ?? 10,
          });
        } else if (decision.kind === 'call') {
          state = gameReducer(state, { type: 'callBet' });
        } else if (decision.kind === 'check') {
          state = gameReducer(state, { type: 'checkBet' });
        } else {
          state = gameReducer(state, { type: 'foldBet' });
        }
        if (betSignature(state) === signature) {
          state = gameReducer(state, { type: 'foldBet' });
        }
        break;
      }

      case 'reveal':
        state = gameReducer(state, { type: 'nextRound' });
        break;

      case 'shootout': {
        const shootout = state.shootout;
        if (!shootout) throw new Error('shootout missing');
        if (shootout.stage === 'countdown') {
          state = gameReducer(state, { type: 'tick' });
        } else if (shootout.stage === 'open') {
          const available = state.players.filter(
            (player) =>
              shootout.contenders.includes(player.id) &&
              !shootout.eliminated.includes(player.id),
          );
          if (!available.length) throw new Error('open shootout without players');
          const chosen = available[(config.seed + steps) % available.length];
          state = gameReducer(state, { type: 'buzz', playerId: chosen.id });
        } else if (shootout.stage === 'answering') {
          const player = state.players.find(
            (candidate) => candidate.id === shootout.buzzedBy,
          );
          if (!player) throw new Error('buzzing player missing');
          const answer = player.isBot
            ? chooseBotShootoutAnswer(state, player)
            : (shootout.question.answers[0] ?? '');
          state = gameReducer(state, { type: 'shootoutAnswer', text: answer });
        } else {
          state = gameReducer(state, { type: 'finishShootout' });
        }
        break;
      }

      default:
        throw new Error(`unexpected phase ${state.phase}`);
    }

    for (const player of state.players) {
      expect(Number.isInteger(player.bankroll)).toBe(true);
      expect(player.bankroll).toBeGreaterThanOrEqual(0);
      expect(player.answers).toHaveLength(4);
    }
    expect(state.pot).toBeGreaterThanOrEqual(0);
  }

  expect(state.phase, `seed ${config.seed} did not finish`).toBe('gameOver');
  expect(steps).toBeLessThan(6000);
  expect(state.round).toBe(config.rounds);
  expect(new Set(state.usedQuestionIds).size).toBe(state.usedQuestionIds.length);
  const served = roundsSeen.flat();
  expect(served).toHaveLength(config.rounds * 4);
  expect(new Set(served).size).toBe(served.length);
  const dealt = new Set(state.usedQuestionIds);
  const servedSet = new Set(served);
  for (const id of servedSet) expect(dealt.has(id)).toBe(true);
  expect(state.usedQuestionIds.length).toBeGreaterThanOrEqual(served.length);
  // Extra used ids can only be tie-shootout questions not dealt in a round.
  for (const id of dealt) {
    if (!servedSet.has(id)) {
      expect(id).not.toBe('');
    }
  }
  expect(state.pot).toBe(0);
  const total = state.players.reduce((sum, player) => sum + player.bankroll, 0);
  expect(total).toBe(750 * state.players.length);

  const classic = config.deck !== 'memes';
  if (classic) {
    expect(state.usedQuestionIds.some((id) => id.startsWith('mem-'))).toBe(false);
  } else {
    expect(state.usedQuestionIds.every((id) => id.startsWith('mem-'))).toBe(true);
  }
  return state;
}

describe('long-session game simulation', () => {
  it('plays meme tables for seven rounds without running out of questions', () => {
    for (let seed = 1; seed <= 10; seed++) {
      playGame({
        mode: 'solo',
        names: ['Tester'],
        rounds: 7,
        seed,
        deck: 'memes',
      });
    }
  });

  it('plays every mode and deck combination to a valid final score', () => {
    const configs: Omit<GameConfig, 'seed'>[] = [
      { mode: 'solo', names: ['Tester'], rounds: 9 },
      { mode: 'duo', names: ['Ada', 'Bram'], rounds: 5 },
      { mode: 'local', names: ['Ada', 'Bram', 'Cleo'], rounds: 9 },
      { mode: 'local', names: ['Ada', 'Bram', 'Cleo'], rounds: 7, deck: 'memes' },
      {
        mode: 'duo',
        names: ['Ada', 'Bram'],
        rounds: 5,
        simultaneous: true,
        bots: 0,
      },
      {
        mode: 'local',
        names: ['Ada', 'Bram', 'Cleo'],
        rounds: 7,
        deck: 'memes',
        simultaneous: true,
        bots: 0,
      },
    ];

    for (const config of configs) {
      for (let seed = 1; seed <= 10; seed++) {
        playGame({ ...config, seed });
      }
    }
  });

  it('plays twenty classic nine-round evenings in a row', () => {
    for (let seed = 101; seed <= 120; seed++) {
      playGame({
        mode: 'local',
        names: ['Ada', 'Bram', 'Cleo'],
        rounds: 9,
        seed,
        simultaneous: true,
        bots: 0,
      });
    }
  });
});
