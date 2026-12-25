"use client";

import Link from "next/link";
import { useState } from "react";
import type { PackSummary } from "@/features/network/protocol";
import { ConfirmDialog } from "@/features/ui/dialog";
import { plural } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function PacksList({
  packs,
  busyId,
  onDuplicate,
  onDelete,
}: {
  packs: PackSummary[];
  busyId: string | null;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<PackSummary | null>(null);
  const mine = packs.filter((p) => p.source === "mine");
  const builtIn = packs.filter((p) => p.source === "builtIn");

  return (
    <div className="packs">
      <div className="packs-head">
        <div>
          <h1>Question packs</h1>
          <p className="muted">
            Write your own categories and clues, or copy a built-in pack and remix it.
          </p>
        </div>
        <Link className="btn btn--primary btn--big" href="/packs/new">
          <Icon name="plus" /> New pack
        </Link>
      </div>

      <section aria-labelledby="mine-title" className="packs-group">
        <h2 id="mine-title">My packs</h2>
        {mine.length === 0 ? (
          <p className="packs-none">
            No packs yet. Start a new one, or copy a built-in pack below.
          </p>
        ) : (
          <ul className="packs-grid">
            {mine.map((pack) => (
              <PackCard key={pack.id} pack={pack} busy={busyId === pack.id}>
                <Link className="btn btn--small btn--primary" href={`/packs/${pack.id}`}>
                  Edit
                </Link>
                <button
                  type="button"
                  className="btn btn--small"
                  onClick={() => onDuplicate(pack.id)}
                  disabled={busyId !== null}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className="btn btn--small"
                  onClick={() => setDeleting(pack)}
                  disabled={busyId !== null}
                >
                  Delete
                </button>
              </PackCard>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="builtin-title" className="packs-group">
        <h2 id="builtin-title">Built in</h2>
        <ul className="packs-grid">
          {builtIn.map((pack) => (
            <PackCard key={pack.id} pack={pack} busy={busyId === pack.id}>
              <button
                type="button"
                className="btn btn--small"
                onClick={() => onDuplicate(pack.id)}
                disabled={busyId !== null}
              >
                Copy to my packs
              </button>
            </PackCard>
          ))}
        </ul>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting?.title ?? ""}”?`}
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
      {/* The pack's board, one cell per clue, so its size shows at a glance. */}
      <span
        className="pack-card__board"
        style={
          { "--cols": pack.categories, "--rows": pack.cluesPerCategory } as React.CSSProperties
        }
        aria-hidden="true"
      />
      <h3 className="pack-card__title name">{pack.title}</h3>
      {pack.description ? <p className="pack-card__desc">{pack.description}</p> : null}
      <p className="pack-card__facts">
        <span className="num">
          {plural(pack.categories, "category", "categories")} ×{" "}
          {plural(pack.cluesPerCategory, "clue")}
        </span>
        {pack.updatedAt ? <span>Updated {dateFormat.format(new Date(pack.updatedAt))}</span> : null}
      </p>
      <div className="row pack-card__actions">{children}</div>
    </li>
  );
}
