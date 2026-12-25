"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import {
  ROOM_CODE_PATTERN,
  type PackSummary,
  type RoomCode,
  type RoomSummary,
  type SessionInfo,
} from "@/features/network/protocol";
import { loginUrl } from "@/features/network/client/api";
import { FitText } from "@/features/ui/fit-text";
import { PageHeader, useAuthErrorMessage } from "@/features/ui/page-chrome";
import { CodeField } from "./code-field";
import { HomeFloor, useHomeFloor } from "./home-floor";
import { HowItWorks } from "./how-it-works";
import { OpenRooms } from "./open-rooms";

export interface HomeScreenProps {
  session: SessionInfo;
  /** null while loading. */
  packs: PackSummary[] | null;
  packsError?: string | null;
  /** Rooms this host still has open. */
  openRooms?: RoomSummary[];
  openRoomsError?: string | null;
  onRetryOpenRooms?: () => void;
  onCloseRoom?: (code: RoomCode) => Promise<void>;
  onCreateGame: (packId: string | undefined) => Promise<void>;
  onJoin: (code: string) => void;
  onSignOut: () => void;
}

export function HomeScreen({
  session,
  packs,
  packsError,
  openRooms = [],
  openRoomsError = null,
  onRetryOpenRooms = () => {},
  onCloseRoom = async () => {},
  onCreateGame,
  onJoin,
  onSignOut,
}: HomeScreenProps) {
  const authError = useAuthErrorMessage();
  const [floor, takeFloor] = useHomeFloor();
  return (
    <div className={`home ${session.signedIn ? "" : "home--signed-out"}`} data-seat={floor.seat}>
      <PageHeader session={session} onSignOut={onSignOut} seat={floor.seat} />
      <main id="main-content">
        <HomeFloor floor={floor} onTake={takeFloor}>
          <h1 id="home-title" className="home-title">
            <FitText
              key={floor.turn}
              text="Beat your friends to the buzzer."
              lines={4}
              fill
              spread
            />
          </h1>
          {session.signedIn ? null : (
            <section className="home-signin" aria-labelledby="signin-title">
              <div>
                <h2 id="signin-title">Sign in to host or play</h2>
                <p>
                  HAM Quiz is for HAM friends. Sign in with your HAM account and you’ll come right
                  back here.
                </p>
              </div>
              {authError ? (
                <p className="banner banner--bad" role="alert">
                  {authError}
                </p>
              ) : null}
              <a className="btn btn--primary btn--big" href={loginUrl("/")}>
                Sign in with HAM
              </a>
            </section>
          )}
        </HomeFloor>

        {session.signedIn ? (
          <div className="page home-page">
            <OpenRooms
              rooms={openRooms}
              error={openRoomsError}
              onRetry={onRetryOpenRooms}
              onClose={onCloseRoom}
            />
            <div className="home-actions">
              <JoinRow seat={floor.seat} onJoin={onJoin} />
              <HostRow packs={packs} packsError={packsError ?? null} onCreateGame={onCreateGame} />
            </div>
          </div>
        ) : null}
        <HowItWorks seat={floor.seat} name={session.signedIn ? session.user.name : null} />
      </main>
    </div>
  );
}

function HostRow({
  packs,
  packsError,
  onCreateGame,
}: {
  packs: PackSummary[] | null;
  packsError: string | null;
  onCreateGame: (packId: string | undefined) => Promise<void>;
}) {
  const id = useId();
  const [packId, setPackId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = packId || packs?.[0]?.id || "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onCreateGame(chosen || undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t create the game. Try again.");
      setBusy(false);
    }
  }

  return (
    <section className="home-host" aria-labelledby={`${id}-title`}>
      <div>
        <h2 id={`${id}-title`}>Host a game</h2>
        <p className="muted">You run the show and keep score. Hosts don’t play.</p>
      </div>
      <form className="home-form" onSubmit={submit}>
        <div className="home-form__label">
          <label className="field__label" htmlFor={`${id}-pack`}>
            Question pack
          </label>
          <span className="field__hint">You can change it in the lobby too.</span>
        </div>
        <div className="home-host__pack">
          <select
            id={`${id}-pack`}
            className="input"
            value={chosen}
            onChange={(event) => setPackId(event.target.value)}
            disabled={!packs || packs.length === 0}
          >
            {packs === null ? <option value="">Loading packs…</option> : null}
            {packs?.map((pack) => (
              <option key={pack.id} value={pack.id}>
                {pack.title}
                {pack.source === "mine" ? " (mine)" : ""} · {pack.categories}×
                {pack.cluesPerCategory}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? "Creating…" : "Create game"}
          </button>
        </div>
        {packsError ? <p className="field__error">{packsError}</p> : null}
        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
        <Link className="btn home-form__side" href="/packs">
          Make your own pack
        </Link>
      </form>
    </section>
  );
}

function JoinRow({ seat, onJoin }: { seat: number; onJoin: (code: string) => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ROOM_CODE_PATTERN.test(code)) {
      setError("Room codes are 5 letters with no vowels, like BCDFG.");
      return;
    }
    onJoin(code);
  }

  return (
    <section className="home-join" aria-labelledby={`${id}-title`}>
      <div>
        <h2 id={`${id}-title`}>Join a game</h2>
        <p className="muted">Enter the code from the big screen.</p>
      </div>
      <form className="home-form" onSubmit={submit} noValidate>
        <div className="home-form__label">
          <label className="field__label" htmlFor={`${id}-code`}>
            Room code
          </label>
          <span id={`${id}-hint`} className="field__hint">
            5 letters, no vowels.
          </span>
        </div>
        <CodeField
          id={`${id}-code`}
          value={code}
          onChange={(next) => {
            setCode(next);
            setError(null);
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
        />
        {error ? (
          <p id={`${id}-error`} className="field__error" role="alert">
            {error}
          </p>
        ) : null}
        {/* Lights up like the buzzer, once there is a whole code to join with. */}
        <button
          type="submit"
          className={`btn home-form__side ${ROOM_CODE_PATTERN.test(code) ? "on-seat" : ""}`}
          data-seat={seat}
        >
          Join
        </button>
      </form>
    </section>
  );
}
