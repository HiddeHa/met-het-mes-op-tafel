import { useState, type Dispatch } from 'react';
import { ANSWER_REVEAL_SECONDS, QUESTIONS_PER_ROUND } from '../game/engine';
import type { GameAction, GameState } from '../game/types';
import type { OnlineGameMeta } from '../net/protocol';
import { BetHistory } from './BetHistory';
import { TimerBar } from './TimerBar';

export function AnswerRevealStage({
  state,
  dispatch,
  online,
}: {
  state: GameState;
  dispatch: Dispatch<GameAction>;
  online?: OnlineGameMeta;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!state.questions.length) return null;

  const humans = state.players.filter((player) => !player.isBot);
  const self = online
    ? (state.players.find((player) => player.id === online.youId) ?? null)
    : (humans.find((player) => player.id === selectedId) ?? humans[0] ?? null);

  return (
    <section className="stage stage--answer-reveal">
      <header className="stage-head">
        <div>
          <p className="eyebrow">Fase 3 · Jouw briefje</p>
          <h2>Zo deed je het</h2>
        </div>
        <TimerBar
          value={state.timeLeft}
          max={ANSWER_REVEAL_SECONDS}
          label="Tijd tot de inzetronde"
        />
      </header>

      {!online && humans.length > 1 && (
        <div
          className="answer-progress review-tabs"
          role="tablist"
          aria-label="Kies je briefje"
        >
          {humans.map((player) => (
            <button
              key={player.id}
              type="button"
              role="tab"
              aria-selected={self?.id === player.id}
              className={`answer-pill review-tab ${
                self?.id === player.id ? 'is-active' : ''
              }`}
              onClick={() => setSelectedId(player.id)}
            >
              <span aria-hidden>{player.avatar}</span>
              {player.name}
              <small>
                {player.correctCount ?? 0}/{QUESTIONS_PER_ROUND}
              </small>
            </button>
          ))}
          <span className="answer-count">Kijk alleen naar je eigen briefje</span>
        </div>
      )}

      <div className="reveal-questions">
        {state.questions.map((question, index) => {
          const given = self?.answers[index] ?? '';
          const correct = Boolean(self?.correctAnswers?.[index]);
          return (
            <article className="reveal-q" key={question.id}>
              <div className="reveal-q-head">
                <span className="answer-num">{index + 1}</span>
                <span className="qcard-cat">{question.category}</span>
              </div>
              <p className="reveal-q-text">{question.question}</p>
              <p className="reveal-q-correct">
                <span>Goede antwoord</span>
                <strong>{question.answers[0]}</strong>
              </p>

              {self && (
                <div className={`reveal-a ${correct ? 'is-good' : 'is-bad'}`}>
                  <span className="reveal-a-name">
                    <span aria-hidden>{self.avatar}</span>
                    {self.name}
                  </span>
                  <span className={`reveal-a-given ${given ? '' : 'is-empty'}`}>
                    {given || '—'}
                  </span>
                  <span className="reveal-a-mark" aria-hidden>
                    {correct ? '✓' : '✗'}
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <BetHistory entries={state.betHistory} rounds={['blind']} />

      <div className="stage-actions">
        <button
          type="button"
          className="btn btn--gold btn--wide"
          onClick={() => dispatch({ type: 'startBetting' })}
        >
          Naar de inzetronde
          <span aria-hidden>→</span>
        </button>
        <p className="fineprint">
          Je ziet alleen je eigen briefje en de goede antwoorden. Wat de andere
          spelers invulden blijft dicht tot na de laatste inzetronde.
        </p>
      </div>
    </section>
  );
}
