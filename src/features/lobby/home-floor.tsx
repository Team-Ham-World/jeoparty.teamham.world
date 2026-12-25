"use client";

import { useState, type ReactNode } from "react";

/** The seat colors by name, for anyone who can't see them. */
const SEATS = ["Marigold", "Indigo", "Pink", "Vermilion", "Emerald", "Lilac"];

export interface Floor {
  /** Whose color fills the top of the page, 1 to 6, and whose it was before. */
  seat: number;
  before: number | null;
  /** Counts changes, so each one gets a new element and its own animation. */
  turn: number;
}

/**
 * The top of the home page works like the TV in a game: six seats along the
 * bottom, and whoever is first fills the screen with their color. Somebody
 * beats you to it when the page opens; press another seat to take it back.
 */
export function useHomeFloor(): [Floor, (seat: number) => void] {
  const [floor, setFloor] = useState<Floor>(() => ({
    seat: 1 + Math.floor(Math.random() * SEATS.length),
    before: null,
    turn: 0,
  }));
  const take = (seat: number) =>
    setFloor((last) =>
      last.seat === seat ? last : { seat, before: last.seat, turn: last.turn + 1 },
    );
  return [floor, take];
}

export function HomeFloor({
  floor,
  onTake,
  children,
}: {
  floor: Floor;
  onTake: (seat: number) => void;
  children: ReactNode;
}) {
  return (
    <section className="home-floor on-seat" data-seat={floor.seat} aria-labelledby="home-title">
      {/* The new color floods over the last one (see home.css). */}
      {floor.before ? (
        <span className="home-floor__color" data-seat={floor.before} aria-hidden="true" />
      ) : null}
      <span
        key={floor.turn}
        className="home-floor__color home-floor__color--flood"
        data-seat={floor.seat}
        style={{ "--at": floor.seat - 1 } as React.CSSProperties}
        aria-hidden="true"
      />
      <div className="home-floor__words">{children}</div>
      <div className="home-seats" role="radiogroup" aria-label="Try the buzzers">
        {SEATS.map((name, index) => {
          const seat = index + 1;
          const isFirst = seat === floor.seat;
          return (
            <label
              key={seat}
              className={`home-seat on-seat ${isFirst ? "joined" : ""}`}
              data-seat={seat}
            >
              <input
                type="radio"
                name="home-seat"
                className="sr-only"
                aria-label={name}
                checked={isFirst}
                onChange={() => onTake(seat)}
              />
              <span aria-hidden="true">{isFirst ? "First!" : "Buzz"}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
