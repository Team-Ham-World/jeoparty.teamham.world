import type { ReactNode } from "react";
import type { HostView, PublicPlayer } from "@/features/engine/contract";
import { FitText } from "@/features/ui/fit-text";
import { seatOf } from "@/features/ui/seat";
import { PingChip } from "./ping";

/** A player in their color: name, what they are doing, how good their connection is. */
export function RosterRow({
  view,
  player,
  ping,
  doing = null,
  children,
}: {
  view: HostView;
  player: PublicPlayer;
  ping: number | null | undefined;
  doing?: string | null;
  /** The score, and a button for this player. */
  children: ReactNode;
}) {
  return (
    <li
      className={`on-seat ${player.connected ? "" : "is-low"}`}
      data-seat={seatOf(view.players, player.id)}
    >
      <span className="host-roster__who">
        <span className="name">
          <FitText text={player.name} lines={2} natural />
        </span>
        <span className="host-roster__state">
          {doing ? <span>{doing}</span> : null}
          {!player.connected ? <span>Away</span> : null}
          <PingChip ms={ping} connected={player.connected} />
        </span>
      </span>
      {children}
    </li>
  );
}
