/**
 * Keeps unsaved pack edits in this browser tab, so browser Back or Sign out
 * can't lose them. Storage can throw (private browsing, quota), and autosave
 * must never break the editor, so every call here swallows those errors.
 */
import type { QuestionPack, ScoringRound } from "@/features/content";
import { MAX_POINTS, TIERS, retitled } from "./pack-draft";

/** Per account, so a second person signing in on this tab never sees someone's draft. */
export function packDraftKey(accountId: string, packId: string | null): string {
  return `ham-quiz:pack-draft:${accountId}:${packId ?? "new"}`;
}

/** Enough shape for the editor to render. Drafts may be incomplete, so this isn't validation. */
function isEditablePack(value: unknown): value is QuestionPack {
  const pack = value as QuestionPack | null;
  return (
    typeof pack?.title === "string" &&
    Array.isArray(pack.scoring?.rounds) &&
    Array.isArray(pack.categories) &&
    pack.categories.every((category) => Array.isArray(category?.clues))
  );
}

/**
 * The editor before this one let a row go without points, or with too many. Neither can be saved,
 * and in a small pack round 2's points are out of sight. So such a row gets a number that works.
 */
function withPoints(pack: QuestionPack): QuestionPack {
  const rounds = pack.scoring.rounds.map((round) => {
    const usual = round.id === pack.scoring.defaultRoundId ? 200 : 400;
    const points = TIERS.map((tier) => [
      tier,
      Math.min(MAX_POINTS, round.pointsByTier[tier] || usual * tier),
    ]);
    return { ...round, pointsByTier: Object.fromEntries(points) as ScoringRound["pointsByTier"] };
  });
  return { ...pack, scoring: { ...pack.scoring, rounds } };
}

interface StoredDraft {
  pack: QuestionPack;
  baseUpdatedAt: string | null;
  /** Which page wrote it, see `THIS_PAGE`. */
  page: number | null;
}

/**
 * When this page was loaded, which tells it from the other pages of the tab. They share its storage,
 * and the browser's Back can wake one up again that was left with a save under way. It is read only
 * once, because Safari works it out anew each time, and not always to the same millisecond.
 */
const THIS_PAGE = performance.timeOrigin;

export function readStoredDraft(key: string): StoredDraft | null {
  try {
    const text = sessionStorage.getItem(key);
    if (text === null) return null;
    const draft: unknown = JSON.parse(text);
    if (draft && typeof draft === "object" && "pack" in draft && isEditablePack(draft.pack)) {
      return {
        pack: withPoints(draft.pack),
        baseUpdatedAt:
          "baseUpdatedAt" in draft && typeof draft.baseUpdatedAt === "string"
            ? draft.baseUpdatedAt
            : null,
        page: "page" in draft && typeof draft.page === "number" ? draft.page : null,
      };
    }
    // Drafts saved before revision tracking contain only the pack.
    return isEditablePack(draft)
      ? { pack: withPoints(draft), baseUpdatedAt: null, page: null }
      : null;
  } catch {
    return null;
  }
}

/** False when the browser has no room for it. Then what was stored there before is still there. */
export function writeStoredDraft(
  key: string,
  pack: QuestionPack,
  baseUpdatedAt: string | null = null,
): boolean {
  const draft: StoredDraft = { pack, baseUpdatedAt, page: THIS_PAGE };
  return store(key, JSON.stringify(draft));
}

function store(key: string, text: string): boolean {
  try {
    sessionStorage.setItem(key, text);
    return true;
  } catch {
    // The beforeunload and link guards still protect this draft.
    return false;
  }
}

/**
 * After a save: what was typed since is a change to the version just saved, and goes on under that
 * pack's name. The editor may be closed by then, because nothing holds up the browser's Back.
 * Another page of the tab can have written since. Its drafts aren't changes to that version, so none
 * of them is touched: not where this one comes from, and not where it would go.
 */
export function moveStoredDraft(
  from: string,
  to: string,
  /** What was in the editor when the save began. */
  pack: QuestionPack,
  /** What the server has: a copy got another title than the one in the editor. */
  saved: { title: string; updatedAt: string },
): void {
  const draft = readStoredDraft(from);
  if (draft?.page !== THIS_PAGE) return;
  if (JSON.stringify(draft.pack) === JSON.stringify(pack)) return clearStoredDraft(from);
  if (from !== to && readStoredDraft(to)) return;
  const edits = retitled(draft.pack, pack.title, saved.title);
  // One copy at a time, because the browser can have room for one and not for two. If the new one
  // doesn't fit, the old one still does.
  clearStoredDraft(from);
  if (!writeStoredDraft(to, edits, saved.updatedAt))
    writeStoredDraft(from, draft.pack, draft.baseUpdatedAt);
}

export function clearStoredDraft(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored, or storage is unavailable.
  }
}

const lastSaveKey = (draftKey: string) => `${draftKey}:last-save`;

/** Before a save goes out: which version of the pack it is meant to replace. */
export function noteSave(draftKey: string, updatedAt: string): void {
  store(lastSaveKey(draftKey), updatedAt);
}

/**
 * Whether the last save from this tab was meant to replace this version. A pack that has it when it
 * is opened hasn't got that save, but can get it yet: the page it came from may be gone, so nobody
 * here would hear of it.
 */
export function isSaveMissing(draftKey: string, updatedAt: string): boolean {
  try {
    return sessionStorage.getItem(lastSaveKey(draftKey)) === updatedAt;
  } catch {
    return false;
  }
}
