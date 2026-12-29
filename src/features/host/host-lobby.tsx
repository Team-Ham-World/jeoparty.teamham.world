"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import {
  MAX_PLAYERS,
  type HostView,
  type PlayerId,
  type SettingsPatch,
} from "@/features/engine/contract";
import type { PackSummary } from "@/features/network/protocol";
import { CopyField } from "@/features/ui/copy-field";
import { ConfirmDialog } from "@/features/ui/dialog";
import { FitText } from "@/features/ui/fit-text";
import { plural } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { PackOptions } from "@/features/ui/pack-options";
import { QrCode } from "@/features/ui/qr-code";
import { BigScreen, BigScreenStatus, type TvLink } from "./display-link";
import type { HostActions } from "./host-screen";
import { LobbySettings, describeSettings, withPatch } from "./lobby-settings";
import { pingStatus } from "./ping";
import { RosterRow } from "./roster-row";
import { useLiveChoice } from "./use-live-choice";

/**
 * Everything before the first clue: get the players in, get the board on the
 * big screen, pick the questions, start. The pack and the settings apply as
 * soon as they're changed, so Start always plays what the page shows.
 */
export function HostLobby({
  view,
  packs,
  joinUrl,
  pings,
  displays,
  actions,
  tvLink,
}: {
  view: HostView;
  packs: PackSummary[];
  joinUrl: string;
  /** Server-measured median ping per player (host only). */
  pings: Record<string, number | null>;
  /** How many big screens are connected. */
  displays: number;
  actions: HostActions;
  tvLink: TvLink;
}) {
  const settingsId = useId();
  const [removing, setRemoving] = useState<{ id: PlayerId; name: string } | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const { revision } = view;
  const changes = useLiveChoice<SettingsPatch>(
    revision,
    (patch) => actions.run({ type: "updateSettings", patch }, { wait: true }),
    withPatch,
  );
  const settings = withPatch(view.settings, changes.choice ?? {});
  /** After any settings still on their way: they belong to the pack before, and may not fit this one. */
  async function choosePack(packId: string) {
    await changes.settled();
    return actions.run({ type: "choosePack", packId }, { wait: true });
  }
  const pack = useLiveChoice<string>(revision, choosePack);
  const isChanging = pack.isWaiting || changes.isWaiting;
  const hasSlowPing = view.players.some(
    (player) => player.connected && pingStatus(pings[player.id] ?? null).kind === "slow",
  );

  function toggleSettings() {
    flushSync(() => setIsSettingsOpen(!isSettingsOpen));
    // On a laptop they open below the fold. (jsdom can't scroll.)
    document.getElementById(settingsId)?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <>
      <div className="host-lobby">
        <section className="host-invite on-paper" aria-labelledby="lobby-invite">
          <h2 id="lobby-invite">Invite players</h2>
          <strong className="host-invite__letters">
            <span className="sr-only">Room code </span>
            <FitText text={view.roomCode} fill spread />
          </strong>
          <CopyField value={joinUrl} label="Join link" hideLabel />
          <QrCode
            value={joinUrl}
            label={`QR code to join room ${view.roomCode}`}
            className="host-invite__qr"
          />
        </section>

        <section className="host-lobby__players" aria-labelledby="lobby-players">
          <div className="host-side__head">
            <h2 id="lobby-players">Players</h2>
            <span className="muted num">
              {view.players.length} of {MAX_PLAYERS}
            </span>
          </div>
          <ul className="host-roster">
            {view.players.map((player) => (
              <RosterRow key={player.id} view={view} player={player} ping={pings[player.id]}>
                <button
                  type="button"
                  className="btn host-roster__button"
                  disabled={!actions.can("removePlayer")}
                  onClick={() => setRemoving({ id: player.id, name: player.name })}
                  aria-label={`Remove ${player.name}`}
                  title="Remove"
                >
                  <Icon name="cross" />
                </button>
              </RosterRow>
            ))}
          </ul>
          <div className="host-open-seats" aria-hidden="true">
            {Array.from({ length: MAX_PLAYERS - view.players.length }, (_, index) => (
              <span key={index} data-seat={view.players.length + index + 1} />
            ))}
          </div>
          {hasSlowPing ? <p className="muted">Slow ping? Move closer to the Wi-Fi.</p> : null}
          {view.waitingPlayers.length > 0 ? (
            <p className="muted">
              Waiting for a seat: {view.waitingPlayers.map((w) => w.name).join(", ")}
            </p>
          ) : null}
        </section>

        <section className="panel host-lobby__display" aria-labelledby="lobby-display">
          <div className="panel__title">
            <h2 id="lobby-display">Big screen</h2>
            <BigScreenStatus connected={displays} />
          </div>
          <BigScreen link={tvLink} connected={displays} />
        </section>

        <div className="panel host-lobby__pack">
          <PackPicker
            view={view}
            packs={packs}
            chosenId={pack.choice ?? view.pack?.id ?? ""}
            disabled={!actions.can("setPack")}
            onChoose={pack.choose}
          />
          <div className="host-setup">
            <p>{describeSettings(settings, view.pack?.dimensions ?? null)}</p>
            <button
              type="button"
              className="btn btn--small"
              aria-expanded={isSettingsOpen}
              aria-controls={settingsId}
              onClick={toggleSettings}
            >
              Settings <Icon name="more" />
            </button>
          </div>
        </div>

        <section
          id={settingsId}
          className="panel host-lobby__settings"
          aria-label="Settings"
          hidden={!isSettingsOpen}
        >
          <LobbySettings
            settings={settings}
            pack={view.pack?.dimensions ?? null}
            // Another pack can bring other settings, so they wait for it.
            disabled={!actions.can("updateSettings") || pack.isWaiting}
            onChange={changes.choose}
          />
        </section>
      </div>

      <section className="host-start" aria-labelledby="lobby-start">
        <h2 id="lobby-start" className="sr-only">
          Start
        </h2>
        {view.startBlockers.length > 0 ? (
          <ul className="host-blockers" aria-label="Before you can start">
            {view.startBlockers.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        ) : (
          <p>
            <strong>{plural(view.players.length, "player")} in.</strong>
            {displays === 0 ? " No big screen yet." : ""}
          </p>
        )}
        <button
          type="button"
          className="btn btn--primary btn--big"
          disabled={!actions.can("startGame") || isChanging || actions.pending === "removePlayer"}
          aria-busy={actions.pending === "startGame" || undefined}
          onClick={() => actions.run({ type: "startGame" })}
        >
          Start game
        </button>
      </section>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.name ?? "player"}?`}
        description="They can come back with the room code."
        confirmLabel="Remove"
        cancelLabel="Keep them"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing)
            void actions.run({ type: "removePlayer", playerId: removing.id }, { wait: true });
          setRemoving(null);
        }}
      />
    </>
  );
}

function PackPicker({
  view,
  packs,
  chosenId,
  disabled,
  onChoose,
}: {
  view: HostView;
  packs: PackSummary[];
  chosenId: string;
  disabled: boolean;
  onChoose: (packId: string) => void;
}) {
  const id = useId();
  const inUse = view.pack;
  // The pack in use shows as the room has it. The list may be older, or its author has gone on since.
  const listed = packs.map((pack) =>
    pack.id === inUse?.id ? { ...pack, title: inUse.title, ...inUse.dimensions, toGo: 0 } : pack,
  );
  const isListed = listed.some((pack) => pack.id === inUse?.id);
  // The one the menu shows, which may still be on its way into the room. If it was saved with gaps
  // since, the room plays the version from before.
  const chosen = packs.find((pack) => pack.id === chosenId);

  return (
    <>
      <div className="panel__title">
        <h2>
          <label htmlFor={id}>Question pack</label>
        </h2>
        {/* In a tab of its own, and with a way back here. What is saved there is in this lobby at once. */}
        {chosen?.source === "mine" ? (
          <span className="row">
            {chosen.toGo > 0 ? <span className="tag num">{chosen.toGo} to go</span> : null}
            <Link
              className="btn btn--small btn--quiet"
              href={`/packs/${chosen.id}?room=${view.roomCode}`}
              target="_blank"
            >
              Edit
            </Link>
          </span>
        ) : null}
      </div>
      <select
        id={id}
        className="input"
        value={chosenId}
        onChange={(event) => onChoose(event.target.value)}
        disabled={disabled}
      >
        {inUse === null ? (
          <option value="" disabled>
            Choose a pack…
          </option>
        ) : null}
        {/* Not in the list while that is loading, or when the pack was deleted. */}
        {inUse && !isListed ? <option value={inUse.id}>{inUse.title}</option> : null}
        <PackOptions packs={listed} />
      </select>
    </>
  );
}
