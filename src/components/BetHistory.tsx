import { formatMoney } from '../game/engine';
import type { BetHistoryEntry } from '../game/types';

const ROUND_LABELS = {
  blind: 'Blinde inzet',
  final: 'Laatste inzetronde',
} as const;

const MOVE_LABELS: Record<BetHistoryEntry['kind'], string> = {
  check: 'checkt',
  call: 'gaat mee',
  raise: 'verhoogt naar',
  fold: 'past',
};

export function BetHistory({
  entries,
  rounds = ['blind', 'final'],
  title = 'Inzetverloop',
}: {
  entries: BetHistoryEntry[];
  rounds?: Array<BetHistoryEntry['round']>;
  title?: string;
}) {
  const groups = rounds.filter((round) =>
    entries.some((entry) => entry.round === round),
  );
  if (groups.length === 0) return null;

  return (
    <div className="bet-history" aria-label={title}>
      <p className="bet-history-title">{title}</p>
      {groups.map((round) => {
        const moves = entries.filter((entry) => entry.round === round);
        const startPot = moves[0].pot - moves[0].amount;
        return (
          <section className="bet-history-group" key={round}>
            <header className="bet-history-head">
              <span>{ROUND_LABELS[round]}</span>
              <strong>
                Pot {formatMoney(startPot)} →{' '}
                {formatMoney(moves[moves.length - 1].pot)}
              </strong>
            </header>
            <ul className="bet-history-list">
              {moves.map((entry, index) => (
                <li
                  className="bet-history-row"
                  key={`${entry.playerId}-${entry.kind}-${index}`}
                >
                  <span className="bet-history-who">{entry.playerName}</span>
                  <span
                    className={`bet-history-move bet-history-move--${entry.kind}`}
                  >
                    {entry.kind === 'raise'
                      ? `${MOVE_LABELS.raise} ${formatMoney(entry.total)}`
                      : entry.kind === 'call'
                        ? `${MOVE_LABELS.call} +${formatMoney(entry.amount)}`
                        : MOVE_LABELS[entry.kind]}
                  </span>
                  <span className="bet-history-pot">
                    {formatMoney(entry.pot)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
