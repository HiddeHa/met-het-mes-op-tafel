import { useState } from 'react';
import {
  DECK_LABELS,
  deckQuestions,
  humanCount,
  roundOptionsForDeck,
} from '../game/engine';
import { randomSeed } from '../game/rng';
import type { GameConfig, GameMode, QuestionDeck } from '../game/types';
import { normalizeRoomCode } from '../net/protocol';
import { Brand } from './Brand';
import { HeaderActions } from './HeaderActions';

function parseTopics(raw: string): string[] {
  return raw
    .split(',')
    .map((topic) => topic.trim())
    .filter(Boolean)
    .slice(0, 4);
}

const MODES: { id: GameMode; name: string; sub: string }[] = [
  { id: 'solo', name: 'Solo', sub: 'Twee bots vullen de tafel aan.' },
  { id: 'duo', name: 'Duo', sub: 'Eén bot vult de derde stoel.' },
  {
    id: 'local',
    name: 'Lokaal',
    sub: 'Om de beurt invullen, achter het schermdoek.',
  },
];

const CLASSIC_CATEGORIES = new Set(
  deckQuestions('classic').map((question) => question.category),
).size;

const DECKS: { id: QuestionDeck; name: string; sub: string }[] = [
  {
    id: 'classic',
    name: DECK_LABELS.classic,
    sub: `${deckQuestions('classic').length} vragen · ${CLASSIC_CATEGORIES} categorieën`,
  },
  {
    id: 'memes',
    name: DECK_LABELS.memes,
    sub: `${deckQuestions('memes').length} memevragen`,
  },
];

interface LobbyProps {
  soundOn: boolean;
  onToggleSound: () => void;
  onOpenRules: () => void;
  onStart: (config: GameConfig) => void;
  onCreateRoom: (
    name: string,
    rounds: number,
    deck: QuestionDeck,
    topics: string[],
  ) => void;
  onJoinRoom: (name: string, code: string) => void;
  onlineBusy: boolean;
  onlineError: string | null;
}

export function Lobby({
  soundOn,
  onToggleSound,
  onOpenRules,
  onStart,
  onCreateRoom,
  onJoinRoom,
  onlineBusy,
  onlineError,
}: LobbyProps) {
  const roomParam = new URLSearchParams(window.location.search)
    .get('room')
    ?.toUpperCase() ?? '';
  const [onlineTab, setOnlineTab] = useState<'create' | 'join'>(
    roomParam ? 'join' : 'create',
  );
  const [joinCode, setJoinCode] = useState(roomParam.slice(0, 5));
  const [names, setNames] = useState(['', '', '']);
  const [rounds, setRounds] = useState(7);
  const [deck, setDeck] = useState<QuestionDeck>('classic');
  const [topicInput, setTopicInput] = useState('');
  const [mode, setMode] = useState<GameMode>('solo');
  const roundOptions = roundOptionsForDeck(deck);
  const topics = deck === 'classic' ? parseTopics(topicInput) : [];
  const humans = humanCount(mode);
  const modeNote = MODES.find((option) => option.id === mode)?.sub;

  function updateName(index: number, value: string) {
    setNames((current) =>
      current.map((name, position) => (position === index ? value : name)),
    );
  }

  function chooseDeck(next: QuestionDeck) {
    setDeck(next);
    if (!roundOptionsForDeck(next).includes(rounds)) setRounds(7);
  }

  function submitOnline() {
    if (onlineTab === 'create') {
      onCreateRoom(names[0], rounds, deck, topics);
    } else {
      onJoinRoom(names[0], joinCode);
    }
  }

  function submitLocal() {
    onStart({
      mode,
      names: names.slice(0, humans),
      rounds,
      deck,
      seed: randomSeed(),
    });
  }

  const joinDisabled = onlineBusy || joinCode.length !== 5;

  return (
    <div className="lobby">
      <div className="lobby-glow" aria-hidden />
      <header className="lobby-top">
        <Brand />
        <HeaderActions
          soundOn={soundOn}
          onToggleSound={onToggleSound}
          onOpenRules={onOpenRules}
        />
      </header>

      <section className="lobby-banner">
        <p className="eyebrow">Het spelprogramma dat je zelf speelt</p>
        <h1 className="banner-title">
          Weet het. Zet het in. <span>Pak de pot.</span>
        </h1>
        <p className="banner-lead">
          Drie spelers, één pot. Iedereen vult in stilte vier vragen in, de
          antwoorden komen op tafel en dan gaat het geld in de pot — dus durf je
          te bluffen?
        </p>
        <ol className="banner-steps">
          <li>
            <span>01</span> Vier vragen, ieder voor zich
          </li>
          <li>
            <span>02</span> Antwoorden eerst, dan inzetten
          </li>
          <li>
            <span>03</span> De meeste goede antwoorden claimen de pot
          </li>
        </ol>
      </section>

      <main className="lobby-grid">
        <section className="table-card table-card--online" aria-label="Online tafel">
          <header className="table-head">
            <div>
              <p className="eyebrow">Online · eigen scherm</p>
              <h2>Speel met een vriend</h2>
            </div>
            <span className="table-badge">2–3 spelers</span>
          </header>

          <label className="name-field name-field--hero">
            <span>Jouw naam</span>
            <input
              value={names[0]}
              onChange={(event) => updateName(0, event.target.value)}
              placeholder="Bijv. Hidde"
              maxLength={18}
              autoComplete="off"
            />
          </label>

          <div className="online-tabs" role="group" aria-label="Online tafel">
            <button
              type="button"
              className={onlineTab === 'create' ? 'is-selected' : ''}
              onClick={() => setOnlineTab('create')}
              aria-pressed={onlineTab === 'create'}
            >
              Nieuwe tafel
            </button>
            <button
              type="button"
              className={onlineTab === 'join' ? 'is-selected' : ''}
              onClick={() => setOnlineTab('join')}
              aria-pressed={onlineTab === 'join'}
            >
              Deelnemen
            </button>
          </div>

          {onlineTab === 'join' ? (
            <>
              <label className="name-field online-code-field">
                <span>Tafelcode</span>
                <input
                  value={joinCode}
                  onChange={(event) =>
                    setJoinCode(normalizeRoomCode(event.target.value))
                  }
                  placeholder="ABCDE"
                  maxLength={5}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                />
              </label>
              <p className="field-note">
                Vraag de code aan de host of open de uitnodigingslink. Je komt in
                de wachtkamer tot de host start.
              </p>
            </>
          ) : (
            <>
              <details className="settings-disclosure">
                <summary>
                  <span>Meer instellingen</span>
                  <em>
                    {DECK_LABELS[deck]} · {rounds} rondes
                    {topics.length > 0 ? ` · ${topics.join(', ')}` : ''}
                  </em>
                </summary>
                <div className="settings-body">
                  <div className="field">
                    <span className="field-label">Vragenset</span>
                    <div
                      className="deck-switch"
                      role="group"
                      aria-label="Vragenset"
                    >
                      {DECKS.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          className={deck === option.id ? 'is-selected' : ''}
                          onClick={() => chooseDeck(option.id)}
                          aria-pressed={deck === option.id}
                        >
                          <strong>{option.name}</strong>
                          <span>{option.sub}</span>
                        </button>
                      ))}
                    </div>
                    <p className="field-note">
                      {deck === 'memes'
                        ? 'Alleen memevragen, uit één categorie. Maximaal zeven rondes.'
                        : `De klassieke triviabank met ${CLASSIC_CATEGORIES} categorieën.`}
                    </p>
                  </div>

                  <div className="field">
                    <span className="field-label">Aantal rondes</span>
                    <div
                      className="segmented"
                      role="group"
                      aria-label="Aantal rondes"
                    >
                      {roundOptions.map((option) => (
                        <button
                          key={option}
                          type="button"
                          className={rounds === option ? 'is-selected' : ''}
                          onClick={() => setRounds(option)}
                          aria-pressed={rounds === option}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>

                  {deck === 'classic' && (
                    <div className="field">
                      <label className="name-field">
                        <span>Eigen onderwerpen</span>
                        <input
                          value={topicInput}
                          onChange={(event) => setTopicInput(event.target.value)}
                          placeholder="Bijv. wielrennen, Frankrijk, de jaren 80"
                          maxLength={120}
                          autoComplete="off"
                        />
                      </label>
                      <p className="field-note">
                        Optioneel, kommagescheiden (max. vier). De spelserver
                        maakt er een eigen vragenset van; lukt dat niet, dan
                        speelt de tafel de klassieke bank.
                      </p>
                    </div>
                  )}
                </div>
              </details>
              <p className="field-note">
                Jij bent de host. Deel de tafelcode in de wachtkamer; de tafel
                start zodra je tweede speler er is.
              </p>
            </>
          )}

          {onlineError && (
            <p className="field-error" role="alert">
              {onlineError}
            </p>
          )}

          <button
            type="button"
            className="btn btn--gold btn--lg btn--wide"
            onClick={submitOnline}
            disabled={onlineTab === 'join' ? joinDisabled : onlineBusy}
          >
            {onlineTab === 'create'
              ? onlineBusy
                ? 'Tafel maken…'
                : 'Tafel maken'
              : onlineBusy
                ? 'Verbinden…'
                : 'Aan tafel'}
            <span aria-hidden>→</span>
          </button>
          <p className="fineprint">
            Je vriend opent dezelfde site en vult de code in. Met z’n tweeën
            speel je zonder bot; een derde speler kan nog aanschuiven.
          </p>
        </section>

        <aside className="table-card table-card--local" aria-label="Lokaal spelen">
          <header className="table-head">
            <div>
              <p className="eyebrow">Lokaal</p>
              <h3>Zelfde scherm</h3>
            </div>
          </header>

          <div
            className="segmented segmented--tight"
            role="group"
            aria-label="Lokale spelmodus"
          >
            {MODES.map((option) => (
              <button
                key={option.id}
                type="button"
                className={mode === option.id ? 'is-selected' : ''}
                onClick={() => setMode(option.id)}
                aria-pressed={mode === option.id}
              >
                {option.name}
              </button>
            ))}
          </div>
          <p className="field-note">{modeNote}</p>

          <div className="name-grid name-grid--local">
            {Array.from({ length: humans }).map((_, index) => (
              <label key={index} className="name-field">
                <span>Speler {index + 1}</span>
                <input
                  value={names[index]}
                  onChange={(event) => updateName(index, event.target.value)}
                  placeholder={`Speler ${index + 1}`}
                  maxLength={18}
                  autoComplete="off"
                />
              </label>
            ))}
          </div>

          <div className="local-settings">
            <label className="compact-field">
              <span>Vragenset</span>
              <select
                value={deck}
                onChange={(event) =>
                  chooseDeck(event.target.value as QuestionDeck)
                }
              >
                {DECKS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="compact-field">
              <span>Rondes</span>
              <select
                value={rounds}
                onChange={(event) => setRounds(Number(event.target.value))}
              >
                {roundOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            className="btn btn--ghost btn--small btn--wide"
            onClick={submitLocal}
          >
            Start lokaal
            <span aria-hidden>→</span>
          </button>
        </aside>
      </main>

      <footer className="lobby-foot">
        <span>Geïnspireerd op de Nederlandse tv-klassieker</span>
        <span className="foot-rule" aria-hidden />
        <span>3 spelers · 1 pot · geen genade</span>
      </footer>
    </div>
  );
}
