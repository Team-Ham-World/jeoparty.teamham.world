"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { clueCount } from "@/features/content";
import type { PackSummary } from "@/features/network/protocol";
import { ConfirmDialog } from "@/features/ui/dialog";
import { plural } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** Takes the focus when the button that had it is gone, along with its pack. */
export const MY_PACKS_ID = "mine-title";
/** Stands in for a pack's id while a file is coming in. */
export const IMPORTING = "importing";

export function PacksList({
  packs,
  busyId,
  onImport,
  onHost,
  onDuplicate,
  onExport,
  onDelete,
}: {
  packs: PackSummary[];
  busyId: string | null;
  onImport: (file: File) => void;
  onHost: (id: string) => void;
  onDuplicate: (id: string) => void;
  /** Downloads it as a file that "Import JSON" takes. */
  onExport: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState<PackSummary | null>(null);
  const mine = packs.filter((p) => p.source === "mine");
  const builtIn = packs.filter((p) => p.source === "builtIn");
  const isBusy = busyId !== null;

  return (
    <div className="packs">
      <h1>Question packs</h1>

      <section aria-labelledby={MY_PACKS_ID} className="packs-group">
        <h2 id={MY_PACKS_ID} tabIndex={-1}>
          My packs
        </h2>
        <ul className="packs-grid">
          <li className="pack-new">
            <Link className="btn btn--primary btn--big" href="/packs/new">
              <Icon name="plus" /> New pack
            </Link>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onImport(file);
              }}
            />
            <button
              type="button"
              className="btn btn--small btn--quiet"
              disabled={isBusy}
              aria-busy={busyId === IMPORTING || undefined}
              onClick={() => fileInput.current?.click()}
            >
              Import JSON
            </button>
          </li>
          {mine.map((pack) => (
            <PackCard key={pack.id} pack={pack} busy={busyId === pack.id}>
              {pack.toGo === 0 ? (
                <HostButton pack={pack} disabled={isBusy} onHost={onHost} />
              ) : null}
              <Link className="btn btn--small" href={`/packs/${pack.id}`}>
                Edit
              </Link>
              <span className="row">
                <button
                  type="button"
                  className="btn btn--small btn--quiet"
                  onClick={() => onDuplicate(pack.id)}
                  disabled={isBusy}
                >
                  Copy
                </button>
                <button
                  type="button"
                  className="btn btn--small btn--quiet"
                  onClick={() => onExport(pack.id)}
                  disabled={isBusy}
                >
                  Export
                </button>
                <button
                  type="button"
                  className="btn btn--small btn--quiet"
                  onClick={() => setDeleting(pack)}
                  disabled={isBusy}
                >
                  Delete
                </button>
              </span>
            </PackCard>
          ))}
        </ul>
      </section>

      <section aria-labelledby="builtin-title" className="packs-group">
        <h2 id="builtin-title">Built in</h2>
        <ul className="packs-grid">
          {builtIn.map((pack) => (
            <PackCard key={pack.id} pack={pack} busy={busyId === pack.id}>
              <HostButton pack={pack} disabled={isBusy} onHost={onHost} />
              <button
                type="button"
                className="btn btn--small btn--quiet"
                onClick={() => onDuplicate(pack.id)}
                disabled={isBusy}
              >
                Copy to my packs
              </button>
            </PackCard>
          ))}
        </ul>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting ? packName(deleting) : ""}”?`}
        description="This can’t be undone. Games already running keep their own copy."
        confirmLabel="Delete pack"
        cancelLabel="Keep it"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) onDelete(deleting.id);
          setDeleting(null);
        }}
      />
    </div>
  );
}

const packName = (pack: PackSummary) => pack.title.trim() || "Untitled pack";

function HostButton({
  pack,
  disabled,
  onHost,
}: {
  pack: PackSummary;
  disabled: boolean;
  onHost: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="btn btn--small"
      disabled={disabled}
      onClick={() => onHost(pack.id)}
    >
      Host a game
    </button>
  );
}

function PackCard({
  pack,
  busy,
  children,
}: {
  pack: PackSummary;
  busy: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="panel pack-card" aria-busy={busy || undefined}>
      {/* Its boards, one cell per clue, so its size shows at a glance. */}
      <span className="pack-card__boards" aria-hidden="true">
        {pack.rounds.map((round, index) => (
          <span
            key={index}
            style={
              {
                "--cols": round.categories,
                "--rows": round.cluesPerCategory,
              } as React.CSSProperties
            }
          />
        ))}
      </span>
      <h3 className="pack-card__title name">{packName(pack)}</h3>
      {pack.description ? <p className="pack-card__desc">{pack.description}</p> : null}
      <p className="pack-card__facts">
        <span className="num">
          {pack.toGo > 0
            ? `${pack.toGo} to go`
            : `${plural(pack.rounds.length, "round")} · ${plural(clueCount(pack.rounds), "clue")}`}
        </span>
        {pack.updatedAt ? <span>Updated {dateFormat.format(new Date(pack.updatedAt))}</span> : null}
      </p>
      <div className="row pack-card__actions">{children}</div>
    </li>
  );
}
