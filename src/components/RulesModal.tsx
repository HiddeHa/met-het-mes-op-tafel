import { useEffect } from 'react';

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">Handleiding</p>
            <h2 id="rules-title">Zo werkt het mes</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Sluiten">
            ×
          </button>
        </header>

        <div className="modal-body">
          <section>
            <h3>1 · Vier vragen</h3>
            <p>
              Elke ronde krijgt de tafel vier vragen uit verschillende
              categorieën. Iedereen begint met <strong>€ 750</strong> en betaalt
              vóór de vragen een verplichte inzet: <strong>€ 10</strong> in
              ronde 1, <strong>€ 20</strong> in ronde 2, <strong>€ 40</strong> in
              ronde 3 en <strong>€ 80</strong> vanaf ronde 4. Die inzet staat
              meteen in de pot.
            </p>
            <p>
              Je vult alle vier de antwoorden op één briefje in. Online vult
              iedereen tegelijk op zijn eigen scherm, met één klok voor de hele
              tafel; bij lokaal spel geef je het scherm door. Je briefje staat op
              slot zodra je op <strong>Briefje op slot</strong> drukt. Lege
              antwoorden tellen als fout.
            </p>
          </section>

          <section>
            <h3>2 · Blind inzetten</h3>
            <p>
              Zodra alle briefjes op slot liggen, opent de eerste inzetronde.
              Je weet dan nog niet wat goed was: je zet blind in op je eigen
              vertrouwen. De verplichte inzet staat al op tafel; de eerste
              speler links van de deler kan <strong>checken, verhogen of
              passen</strong>. Daarna kun je checken, meegaan, verhogen met
              stappen van € 5 (maximaal € 50 bovenop de verplichte inzet) of
              passen. De blinde ronde is kort: je hebt 15 seconden per beurt.
            </p>
          </section>

          <section>
            <h3>3 · Jouw briefje</h3>
            <p>
              Na de blinde inzetronde zie je je eigen briefje: wat je invulde,
              welke antwoorden goed waren en wat de juiste antwoorden zijn. De
              briefjes van de andere spelers blijven dicht tot na de laatste
              inzetronde.
            </p>
          </section>

          <section>
            <h3>4 · Laatste inzetronde</h3>
            <p>
              Nu je weet hoe je zelf deed, opent de tweede inzetronde. Je kunt
              opnieuw checken, meegaan, verhogen (stappen van € 10) of passen.
              Elke extra inzet gaat direct van je bankroll naar de pot. Passen
              betekent: je inzet blijft liggen, maar je maakt geen aanspraak
              meer op de pot. Blijft er nog maar één speler over, dan sluit de
              inzetronde meteen.
            </p>
            <ul>
              <li><strong>Check</strong> — je inzet staat al gelijk; je blijft in zonder bij te leggen.</li>
              <li><strong>Call</strong> — je legt hetzelfde bedrag als de hoogste inzet.</li>
              <li><strong>Raise</strong> — je verhoogt de hoogste inzet met minimaal € 10.</li>
              <li><strong>Fold</strong> — je doet niet meer mee om de pot. Je inzet blijft liggen.</li>
            </ul>
          </section>

          <section>
            <h3>5 · Onthullen</h3>
            <p>
              Na de laatste inzetronde gaan alle briefjes open. De pot gaat naar
              de speler met de <strong>meeste goede antwoorden</strong> van de
              spelers die niet gepast hebben. Bij een gelijke stand gaan die
              spelers een shootout aan om de pot.
            </p>
            <p>
              Had geen van de overgebleven spelers een goed antwoord? Dan blijft
              de pot liggen en groeit hij door naar de volgende ronde. Wie past,
              kan de pot niet winnen — ook niet met vier goede antwoorden.
            </p>
          </section>

          <section>
            <h3>Shootout</h3>
            <p>
              Bij een gelijke stand om de pot mogen alleen de spelers met de
              hoogste score bellen. Goed antwoord = de hele pot. Fout antwoord =
              je ligt eruit: bij twee spelers wint de ander meteen, bij drie
              spelers volgt een nieuwe vraag voor de twee die overblijven. Belt
              niemand op tijd, dan komt er een nieuwe vraag. Zijn de vragen op,
              dan wordt de pot verdeeld. Na de laatste ronde volgt direct de
              eindstand.
            </p>
            <p className="modal-note">
              Toetsenbord: <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> om te buzzen
              (per stoel), <kbd>Enter</kbd> om een inzet of shootoutantwoord te
              bevestigen. Het briefje gaat pas op slot met de knop.
            </p>
          </section>
        </div>

        <footer className="modal-foot">
          <button type="button" className="btn btn--gold" onClick={onClose}>
            Speel verder
          </button>
        </footer>
      </div>
    </div>
  );
}
