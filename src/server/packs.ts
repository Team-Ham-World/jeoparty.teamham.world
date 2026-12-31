import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  copyTitle,
  packGaps,
  parsePackDraftJson,
  parseQuestionPackJson,
  pictureRefs,
  replacePictures,
  roundSizes,
  type QuestionPack,
} from "@/features/content";
import type { PackDocument, PackSummary } from "@/features/network/protocol";
import type { SqlDatabase } from "./storage";
import { HttpError } from "./http";
import type { Pictures } from "./pictures";

const MAX_PACK_BYTES = 256 * 1024;
const MAX_PACKS_PER_ACCOUNT = 50;
function serializePack(raw: unknown): string {
  const json = JSON.stringify(raw);
  if (Buffer.byteLength(json) > MAX_PACK_BYTES)
    throw new HttpError(413, "badRequest", "Packs must be at most 256 KiB.");
  return json;
}
function summarize(pack: QuestionPack) {
  return {
    title: pack.title,
    description: pack.description ?? null,
    rounds: roundSizes(pack.dimensions),
    toGo: packGaps(pack).length,
  };
}
/** Saved packs may still have blanks; `resolve` is what keeps those out of games. */
function validatedDraft(raw: unknown): QuestionPack {
  const result = parsePackDraftJson(serializePack(raw));
  if (!result.ok)
    throw new HttpError(400, "invalidPack", "The pack is invalid.", {
      validationErrors: result.errors,
    });
  return result.data;
}
export class Packs {
  readonly builtIns = new Map<string, QuestionPack>();
  constructor(
    private db: SqlDatabase,
    private pictures: Pictures,
    directory = path.resolve("src/features/content/samples"),
  ) {
    for (const file of readdirSync(directory)
      .sort()
      .filter((file) => file.endsWith(".json"))) {
      const result = parseQuestionPackJson(readFileSync(path.join(directory, file), "utf8"));
      if (!result.ok) throw new Error(`Invalid built-in pack: ${file}`);
      if (this.builtIns.has(result.data.id)) throw new Error("Duplicate built-in pack id");
      this.builtIns.set(result.data.id, result.data);
    }
    // Backfill once on upgrade. Listing never parses answer-bearing documents.
    this.db.run(`UPDATE packs SET summary_json = json_object(
      'title', json_extract(pack_json, '$.title'),
      'description', json_extract(pack_json, '$.description'),
      'categories', json_extract(pack_json, '$.dimensions.categories'),
      'cluesPerCategory', json_extract(pack_json, '$.dimensions.cluesPerCategory')
    ) WHERE summary_json IS NULL`);
    if (!this.builtIns.size) throw new Error("No built-in packs found");
  }
  document(id: string, ownerId: string): PackDocument {
    const row = this.db.get<{ pack_json: string; updated_at: string }>(
      "SELECT pack_json, updated_at FROM packs WHERE id = ? AND owner_id = ?",
      id,
      ownerId,
    );
    if (!row) throw new HttpError(404, "notFound", "Pack not found.");
    return {
      id,
      pack: validatedDraft(JSON.parse(row.pack_json)),
      updatedAt: row.updated_at,
    };
  }
  private find(id: string, ownerId: string): QuestionPack {
    return structuredClone(this.builtIns.get(id) ?? this.document(id, ownerId).pack);
  }
  /** The pack for a game, so it has to be finished. The first built-in one by default. */
  resolve(id: string | undefined, ownerId: string): QuestionPack {
    const selected = id ?? this.builtIns.keys().next().value;
    if (!selected) throw new HttpError(404, "notFound", "Pack not found.");
    const pack = this.find(selected, ownerId);
    if (packGaps(pack).length)
      throw new HttpError(400, "invalidPack", "This pack isn’t finished yet.");
    return pack;
  }
  list(ownerId: string): PackSummary[] {
    return [
      ...[...this.builtIns].map(([id, pack]): PackSummary => ({
        id,
        ...summarize(pack),
        source: "builtIn",
        updatedAt: null,
      })),
      ...this.db
        .all<{ id: string; summary_json: string; updated_at: string }>(
          "SELECT id, summary_json, updated_at FROM packs WHERE owner_id = ? ORDER BY updated_at DESC",
          ownerId,
        )
        .map((row): PackSummary => {
          const { categories, cluesPerCategory, ...summary } = JSON.parse(row.summary_json);
          return {
            toGo: 0, // Packs saved before drafts existed are all finished.
            // Packs saved before rounds had sizes of their own have one for all their categories.
            rounds: roundSizes({ categories, cluesPerCategory }),
            ...summary,
            id: row.id,
            source: "mine",
            updatedAt: row.updated_at,
          };
        }),
    ];
  }

  /** Copy a built-in or own pack into the owner's packs, marking the title as a copy. */
  duplicate(id: string, ownerId: string): PackDocument {
    const source = this.find(id, ownerId);
    return this.save({ ...source, title: copyTitle(source.title) }, ownerId);
  }

  save(
    raw: unknown,
    ownerId: string,
    existingId?: string,
    expectedUpdatedAt?: string,
  ): PackDocument {
    let updatedMs = Date.now();
    if (existingId) {
      const stored = this.db.get<{ updated_at: string }>(
        "SELECT updated_at FROM packs WHERE id = ? AND owner_id = ?",
        existingId,
        ownerId,
      );
      if (!stored) throw new HttpError(404, "notFound", "Pack not found.");
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== stored.updated_at)
        throw new HttpError(
          409,
          "conflict",
          "This pack was changed somewhere else since you opened it. Reload it before saving again.",
        );
      // This timestamp is also the edit revision. Same-tick saves must get distinct revisions.
      const previousMs = Date.parse(stored.updated_at);
      if (updatedMs <= previousMs) updatedMs = previousMs + 1;
    }
    if (
      !existingId &&
      this.db.get<{ n: number }>("SELECT count(*) n FROM packs WHERE owner_id = ?", ownerId)!.n >=
        MAX_PACKS_PER_ACCOUNT
    )
      throw new HttpError(
        409,
        "conflict",
        "An account can save at most 50 packs. Delete a pack first.",
      );
    const id = existingId ?? randomUUID();
    if (this.builtIns.has(id)) throw new HttpError(409, "conflict", "Built-in ids are reserved.");
    const draft = validatedDraft({ ...validatedDraft(raw), id });
    const updatedAt = new Date(updatedMs).toISOString();
    // Together, so that a pack that can't be saved leaves no copies of its pictures behind.
    const pack = this.db.transaction(() => {
      const pack = this.withOwnPictures(draft, ownerId);
      this.db.run(
        "INSERT INTO packs(id, owner_id, pack_json, updated_at, summary_json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET pack_json = excluded.pack_json, updated_at = excluded.updated_at, summary_json = excluded.summary_json",
        id,
        ownerId,
        serializePack(pack),
        updatedAt,
        JSON.stringify(summarize(pack)),
      );
      return pack;
    });
    return { id, pack, updatedAt };
  }
  /**
   * A pack that comes from a file can use pictures of another account, and that one may clear them
   * some day. So this account gets copies. Whoever has a picture's id can open it anyway.
   */
  private withOwnPictures(pack: QuestionPack, ownerId: string): QuestionPack {
    const refs = pictureRefs(pack);
    const owned = this.pictures.ownedIds(ownerId);
    const own = new Map(
      [...new Set(refs.map(({ id }) => id))].map((id) => [
        id,
        owned.has(id) ? id : this.pictures.copyTo(ownerId, id),
      ]),
    );
    const validationErrors = refs
      .filter(({ id }) => !own.get(id))
      .map(({ path }) => ({
        path,
        message: "This picture isn't in your account any more. Add it again.",
      }));
    if (validationErrors.length)
      throw new HttpError(400, "invalidPack", "The pack is invalid.", { validationErrors });
    return replacePictures(pack, (id) => own.get(id) ?? null);
  }
  delete(id: string, ownerId: string): void {
    const deleted = this.db.run("DELETE FROM packs WHERE id = ? AND owner_id = ?", id, ownerId);
    if (!deleted.changes) throw new HttpError(404, "notFound", "Pack not found.");
  }
}
