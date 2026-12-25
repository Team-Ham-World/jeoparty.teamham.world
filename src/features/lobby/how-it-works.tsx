import { FitText } from "@/features/ui/fit-text";
import { Icon } from "@/features/ui/icons";

/*
  How a game works: one clue on the three screens it runs on, picked on the
  TV, buzzed on a phone and judged on the host's laptop. The screens are small
  copies of the real ones, and they stand on a floor in the visitor's color.
  They are pictures; the sentences under them say the same in words.
*/

const VALUES = ["200", "400", "600", "800", "1,000"];
/** The clues left on the TV: for each category, how many are gone from the top. */
const PLAYED = [2, 1, 3, 0, 2, 1];
const SCORES = ["1,200", "800", "−200", "2,400", "600", "1,000"];
/** Made up, so it gives nothing away from a real pack. */
const CLUE = "Press this first and the whole room turns your color.";
const ANSWER = "What is the buzzer?";

interface Visitor {
  seat: number;
  /** null when signed out. */
  name: string | null;
}

function Tv({ seat, name }: Visitor) {
  return (
    <div className="mini mini--tv" aria-hidden="true">
      <div className="mini__screen">
        <div className="mini-tv__floor on-seat" data-seat={seat}>
          <FitText className="mini-tv__picks" text={name ? `${name} picks` : "You pick!"} fill />
          <div className="mini-tv__board">
            {PLAYED.map((played, column) =>
              VALUES.map((value, row) =>
                row < played ? null : (
                  <span key={value + column} style={{ gridArea: `${row + 1} / ${column + 1}` }}>
                    {value}
                  </span>
                ),
              ),
            )}
          </div>
        </div>
        <div className="mini-tv__scores">
          {SCORES.map((score, index) => (
            <span
              key={score}
              className={`on-seat ${index + 1 === seat ? "joined" : ""}`}
              data-seat={index + 1}
            >
              {score}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Phone({ seat }: Visitor) {
  return (
    <div className="mini mini--phone" aria-hidden="true">
      <div className="mini__screen">
        <p>{CLUE}</p>
        <div className="mini-phone__buzzer on-seat" data-seat={seat}>
          <FitText text="Buzz!" fill />
        </div>
      </div>
    </div>
  );
}

function Laptop({ seat, name }: Visitor) {
  return (
    <div className="mini mini--laptop" aria-hidden="true">
      <div className="mini__screen">
        <div className="mini-laptop__read">
          <p>{CLUE}</p>
          <p className="mini-laptop__answer">{ANSWER}</p>
        </div>
        <div className="mini-laptop__judge on-seat" data-seat={seat}>
          <p>{name ?? "You"}</p>
          <span className="mini-laptop__right">
            <Icon name="check" /> Correct
          </span>
          <span className="mini-laptop__wrong">
            <Icon name="cross" /> Incorrect
          </span>
        </div>
        <div className="mini-laptop__players">
          {SCORES.map((score, index) => (
            <span key={score} className="on-seat" data-seat={index + 1} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function HowItWorks(visitor: Visitor) {
  return (
    <section className="home-how" aria-labelledby="how-title">
      <h2 id="how-title">How a game works</h2>
      <ol className="home-steps on-seat" data-seat={visitor.seat}>
        <li>
          <Tv {...visitor} />
          <p>
            <strong>The host</strong> creates a game, picks a question pack and puts the board on a
            TV with the display link.
          </p>
        </li>
        <li>
          <Phone {...visitor} />
          <p>
            <strong>Players (2–6)</strong> join with the{" "}
            <span className="whitespace-nowrap">5-letter</span> room code and use their phone as a
            buzzer.
          </p>
        </li>
        <li>
          <Laptop {...visitor} />
          <p>
            <strong>The host</strong> reads each clue, opens the buzzers and judges answers. Highest
            score wins.
          </p>
        </li>
      </ol>
    </section>
  );
}
