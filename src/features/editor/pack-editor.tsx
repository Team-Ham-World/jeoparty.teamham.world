"use client";

import Link from "next/link";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  copyTitle,
  validatePackDraft,
  type Category,
  type PictureId,
  type QuestionPack,
  type ValidationError,
} from "@/features/content";
import { ConfirmDialog, Dialog } from "@/features/ui/dialog";
import { plural } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { useToast } from "@/features/ui/toasts";
import { ANSWER_ID, CluePanel, PANEL_ID, PROMPT_ID } from "./clue-panel";
import { GrowingField } from "./growing-field";
import {
  clearStoredDraft,
  isSaveMissing,
  readStoredDraft,
  writeStoredDraft,
} from "./pack-autosave";
import { PackBoard, cellId, isTurned, phoneOrder, titleId } from "./pack-board";
import {
  BOARD_COLUMNS,
  addSecondBoard,
  categoryName,
  contentOf,
  describeSpot,
  findClue,
  gapsIn,
  isBlankCategory,
  isSecondBoardWritten,
  moveCategory,
  nextClueId,
  openPack,
  packForSave,
  removeCategory,
  removeSecondBoard,
  retitled,
  spotAt,
  swapClues,
  updateCategory,
  updateClue,
  type Spot,
} from "./pack-draft";
import { friendlyMessage } from "./pack-file";
import { firstImageFile, storePicture } from "./picture-field";
import { useUnsavedGuard } from "./use-unsaved-guard";

const PACK_TITLE_ID = "ed-title";
/** Everything that keeps the pack from being saved, above the board. */
const TROUBLE_ID = "ed-trouble";
/** Then there is nothing left to save to. */
const DELETED = "This pack has been deleted.";
/** Where "Add round 2" is, and then what is about round 2, right above its board. */
const ROUND_2_ID = "ed-round-2";

export interface PackEditorProps {
  initial: QuestionPack;
  /** The pack's id on the server; null until it's saved for the first time. */
  storedId: string | null;
  /** Revision of the last loaded or saved pack, when editing a server pack. */
  savedUpdatedAt?: string | null;
  /**
   * Saves the pack, finished or not, and returns its id. A `newTitle` makes a second
   * pack with that title, and the editor goes on with that one. Throw an ApiError-like
   * `{ validationErrors }` to point at clues.
   */
  onSave: (pack: QuestionPack, newTitle?: string) => Promise<string>;
  /** Starts a game with the saved pack. Only offered when nothing is missing. */
  onHost: (id: string) => Promise<void>;
  /**
   * Opened from a lobby: `onHost` goes back there instead of starting another game. That is always
   * offered, because the lobby still has the last version of the pack that was finished.
   */
  isForLobby?: boolean;
  onUploadPicture: (jpeg: Blob) => Promise<PictureId>;
  /** Navigate in-app (used after "Save before you leave?"). */
  onNavigate: (href: string) => void;
  /** Show these errors on first render (previews and tests). */
  initialErrors?: ValidationError[];
  /** Where to keep unsaved work in this browser tab. Leave out to skip autosaving. */
  draftKey?: string;
}

interface Problem {
  spot: Spot;
  message: string;
}

/** What `onSave` can throw, an ApiError for example. */
interface SaveError {
  code?: string;
  validationErrors?: ValidationError[];
}

/**
 * The pack editor: the pack as the board it will be, and the open clue beside
 * it. A pack can be saved at any time. "4 to go" counts what it still needs
 * before it can be played, and pressing it goes there.
 */
export function PackEditor({
  initial,
  storedId,
  savedUpdatedAt = null,
  onSave,
  onHost,
  isForLobby = false,
  onUploadPicture,
  onNavigate,
  initialErrors = [],
  draftKey,
}: PackEditorProps) {
  const toast = useToast();
  const [sheet, setSheet] = useState(() => openPack(initial));
  const [atStart] = useState(() => compareWithDraft(sheet, savedUpdatedAt, draftKey));
  // What the server has. Null while that isn't certain: a save that failed, or whose page was left,
  // may get there all the same. Then the pack counts as unsaved until the next save goes through.
  const [saved, setSaved] = useState(atStart.saved);
  const gaps = useMemo(() => gapsIn(sheet), [sheet]);
  const [selectedId, setSelectedId] = useState(() => startingClue(sheet));
  const [problems, setProblems] = useState<Problem[]>(() => locate(initialErrors, sheet));
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [removing, setRemoving] = useState<Category | "round 2" | null>(null);
  const [saveConflict, setSaveConflict] = useState<string | null>(null);
  const [draftConflict, setDraftConflict] = useState<{ baseUpdatedAt: string | null } | null>(null);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  // Unsaved work from an earlier visit, waiting for the author to restore or discard it.
  const [storedDraft, setStoredDraft] = useState(atStart.storedDraft);
  const lastGap = useRef<string | null>(null);
  // Where the author is by now, for when the server answers.
  const latest = useRef({ sheet, selectedId });
  useEffect(() => {
    latest.current = { sheet, selectedId };
  }, [sheet, selectedId]);
  const pictureActionCount = useRef(0);
  const latestPictureAction = useRef(new Map<string, number>());
  const [uploading, setUploading] = useState<ReadonlySet<string>>(() => new Set());

  const dirty = contentOf(sheet) !== saved;
  // The clue can be gone by now, with its category.
  const isUploading = [...uploading].some((clueId) => findClue(sheet, clueId));
  const open = findClue(sheet, selectedId)!; // Whatever replaces or removes it selects another one.
  /** Round 1 plays the first six categories, so round 2 begins with the seventh. */
  const hasRound2 = sheet.categories.length > BOARD_COLUMNS;
  const started = sheet.categories.filter((category) => !isBlankCategory(category)).length;
  const missing = (hasRound2 ? 2 : 1) * BOARD_COLUMNS - started;
  const baseUpdatedAt = draftConflict ? draftConflict.baseUpdatedAt : savedUpdatedAt;
  const conflictMessage = draftConflict
    ? draftConflict.baseUpdatedAt === null
      ? "The saved version for this draft is unknown."
      : "This pack changed elsewhere after you started this draft."
    : saveConflict;
  const isReady = !saving && !storedDraft && !isUploading;
  const canSave = dirty && isReady && !conflictMessage;
  const canHost = isReady && !starting && (dirty ? canSave : storedId !== null);
  // During a save the server is getting another version, even if this one is the last saved one again.
  const isUnsaved = dirty || saving || isUploading;
  const guard = useUnsavedGuard(isUnsaved);

  // Browser Back and Sign out leave this page with no warning, so keep every change.
  // `saved` is a dependency so edits typed during a save are stored again afterwards.
  useEffect(() => {
    if (!draftKey || storedDraft) return; // Don't overwrite a draft still awaiting a decision.
    if (dirty || saving) writeStoredDraft(draftKey, packForSave(sheet), baseUpdatedAt);
    else clearStoredDraft(draftKey);
  }, [draftKey, storedDraft, dirty, saving, sheet, saved, baseUpdatedAt]);

  // The cursor starts in the first thing that is missing, once the question about an earlier draft
  // is answered. Not on a touch screen, where that would bring up the keyboard.
  const onOpened = useEffectEvent(() => {
    if (conflictMessage) return showTrouble();
    if (gaps.length === 0 || storedDraft || isTouchScreen()) return;
    const [{ categoryId, clueId }] = gaps;
    if (clueId) focusEnd(open.clue.prompt.trim() ? ANSWER_ID : PROMPT_ID);
    else focusEnd(categoryId ? titleId(categoryId) : PACK_TITLE_ID);
  });
  useEffect(() => onOpened(), [storedDraft]);

  // A link pressed during a save waits for it, and is followed if that saved everything.
  const onSaved = useEffectEvent(() => {
    if (guard.pendingHref && !isUnsaved) onNavigate(guard.pendingHref);
  });
  useEffect(() => onSaved(), [saved, saving]);

  /** Goes on with another version of the pack: the draft, or what the server has. */
  function replaceWith(pack: QuestionPack): QuestionPack {
    const next = openPack(pack);
    dropUploads();
    setSheet(next);
    setSelectedId(startingClue(next));
    setProblems([]);
    return next;
  }

  // ------------------------------------------------------------- moving around

  function openClue(clueId: string, focus: "field" | "cell" = "field") {
    const clue = findClue(sheet, clueId)?.clue;
    if (!clue) return;
    // Right away, because the cursor goes into the panel below.
    flushSync(() => setSelectedId(clueId));
    const panel = document.getElementById(PANEL_ID);
    if (panel) panel.scrollTop = 0; // In a small window it scrolls.
    const cell = document.getElementById(cellId(clueId));
    if (focus === "cell") {
      cell?.focus();
      return;
    }
    // On a phone the panel is now below this category, and what was above it has moved.
    if (cell && isTurned(cell)) cell.parentElement?.scrollIntoView({ block: "start" });
    if (!clue.prompt.trim()) focusEnd(PROMPT_ID);
    else if (!clue.answer.trim()) focusEnd(ANSWER_ID);
    else if (!isTouchScreen()) focusEnd(PROMPT_ID);
    else {
      // Nothing left to write, so the keyboard doesn't have to cover half of the screen.
      if (!panel?.contains(document.activeElement)) panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: "nearest" });
    }
  }

  function openCategory({ id, title, clues }: Category) {
    openClue(clues[0].id);
    if (!title.trim()) focusEnd(titleId(id));
  }

  function show({ categoryId, clueId }: Spot) {
    const firstClueId = sheet.categories.find(({ id }) => id === categoryId)?.clues[0].id;
    if (firstClueId) openClue(clueId ?? firstClueId);
    if (!clueId) focusEnd(categoryId ? titleId(categoryId) : PACK_TITLE_ID);
  }

  /** Pressing it again without writing anything moves on to the next gap. */
  function showNextGap() {
    const keyOf = ({ categoryId, clueId }: Spot) => clueId ?? categoryId ?? "title";
    const next = gaps[(gaps.findIndex((gap) => keyOf(gap) === lastGap.current) + 1) % gaps.length];
    lastGap.current = keyOf(next);
    show(next);
  }

  const nextId = nextClueId(sheet, open.clue.id);
  function showNextClue() {
    const next = nextId ? findClue(sheet, nextId) : null;
    if (next?.row === 0) openCategory(next.category);
    else if (next) openClue(next.clue.id);
  }

  // ------------------------------------------------------------ saving, hosting

  /** Resolves to the pack's id, or to null when it couldn't be saved. See `onSave` for `newTitle`. */
  async function store(newTitle?: string): Promise<string | null> {
    const pack = sheet;
    const isCopy = newTitle !== undefined;
    const field = currentField();

    /** Stays on the page, and goes to where it says what is in the way. */
    function stop(say: () => void) {
      flushSync(() => {
        guard.cancel();
        say();
      });
      // An author who has gone on, or is about to in another field, keeps the cursor. Pressing Save
      // again leads there.
      const now = currentField();
      const isElsewhere =
        latest.current.selectedId !== selectedId || (now !== null && now !== field);
      if (latest.current.sheet === pack && !isElsewhere) showTrouble();
    }

    const candidate = packForSave(pack);
    const local = validatePackDraft(candidate);
    if (!local.ok) {
      stop(() => setProblems(locate(local.errors, pack)));
      return null;
    }
    setSaving(true);
    setProblems([]);
    try {
      const id = await onSave(candidate, newTitle);
      // Right away: "Back to the lobby" closes the tab next, and the browser would ask about changes
      // for as long as the page says there are some.
      flushSync(() => {
        if (isCopy) setSheet((current) => retitled(current, pack.title, newTitle));
        setSaved(contentOf(isCopy ? { ...pack, title: newTitle } : pack));
        setSaveConflict(null);
        setDraftConflict(null);
        setSaving(false);
      });
      return id;
    } catch (error) {
      setSaved(null);
      const message = error instanceof Error ? error.message : "Couldn’t save. Try again.";
      const { code, validationErrors } = error as SaveError;
      if (validationErrors && validationErrors.length > 0)
        stop(() => setProblems(locate(validationErrors, pack)));
      else if (code === "conflict" && storedId && !isCopy) stop(() => setSaveConflict(message));
      else if (code === "notFound" && storedId && !isCopy) stop(() => setSaveConflict(DELETED));
      else {
        guard.cancel();
        toast(message);
      }
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function save(): Promise<string | null> {
    // It would only fail again. The way out is above the board, which can be far up.
    if (conflictMessage) showTrouble();
    return canSave ? store() : null;
  }

  // Ctrl+S, or Cmd+S on a Mac. Wherever the cursor is: the browser's own "Save page" is no use here.
  const onSaveKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key.toLowerCase() !== "s" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    void save();
  });
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent) => onSaveKey(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  /** The way out when the saved pack has changed since, or is gone: keep both, or what there is. */
  const saveAsNew = () => store(saveConflict === DELETED ? sheet.title : copyTitle(sheet.title));

  /** From here on nothing more can be written: it would miss the save, and go with the page. */
  async function host() {
    setStarting(true);
    try {
      const id = dirty ? await save() : storedId;
      // It stays that way after this, because the lobby is about to open.
      if (id) return await onHost(id);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn’t start a game. Try again.");
    }
    setStarting(false);
  }

  // ------------------------------------------------------------------ pictures

  function startPictureAction(clueId: string): () => boolean {
    const action = ++pictureActionCount.current;
    latestPictureAction.current.set(clueId, action);
    setProblems((list) => list.filter(({ spot }) => spot.clueId !== clueId));
    return () => latestPictureAction.current.get(clueId) === action;
  }

  function markUploading(clueId: string, on: boolean) {
    setUploading((current) => {
      const next = new Set(current);
      if (on) next.add(clueId);
      else next.delete(clueId);
      return next;
    });
  }

  /** For when this version of the pack goes: its uploads go too, even where a clue id matches. */
  function dropUploads() {
    latestPictureAction.current.clear();
    setUploading(new Set());
  }

  async function attachPicture(clueId: string, file: File) {
    const isLatest = startPictureAction(clueId);
    markUploading(clueId, true);
    try {
      const id = await storePicture(file, onUploadPicture);
      if (isLatest())
        setSheet((current) =>
          updateClue(current, clueId, ({ picture }) => ({
            picture: { id, alt: picture?.alt ?? "" },
          })),
        );
    } catch (error) {
      if (isLatest())
        toast(error instanceof Error ? error.message : "Couldn’t add the picture. Try again.");
    } finally {
      if (isLatest()) markUploading(clueId, false);
    }
  }

  function removePicture(clueId: string) {
    startPictureAction(clueId);
    markUploading(clueId, false);
    setSheet((current) => updateClue(current, clueId, () => ({ picture: undefined })));
  }

  function pictureTarget(clueId: string) {
    return {
      onPaste(event: ClipboardEvent<HTMLElement>) {
        const file = firstImageFile(event.clipboardData.files);
        if (!file) return;
        event.preventDefault();
        void attachPicture(clueId, file);
      },
      onDragOver(event: DragEvent<HTMLElement>) {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const file = firstImageFile(event.dataTransfer.files);
        if (!file) return;
        event.preventDefault();
        openClue(clueId, "cell");
        void attachPicture(clueId, file);
      },
    };
  }

  // ------------------------------------------------------ categories and rounds

  /** Asks first if that throws away more than the title of a category. */
  function askToRemove(what: Category | "round 2") {
    const isWritten =
      what === "round 2" ? isSecondBoardWritten(sheet) : !isBlankCategory({ ...what, title: "" });
    if (isWritten) setRemoving(what);
    else remove(what);
  }

  function remove(what: Category | "round 2") {
    if (what === "round 2") removeRound();
    else removeColumn(what);
  }

  function removeColumn({ id }: Category) {
    const column = sheet.categories.findIndex((category) => category.id === id);
    const next = removeCategory(sheet, id);
    // The category that moved up into its place. In a draft that is too long there may be none.
    const { clues } = next.categories[column] ?? next.categories[column - 1];
    const clueId = clues[0].id;
    flushSync(() => {
      setSheet(next);
      setSelectedId(clueId);
      setRemoving(null);
    });
    document.getElementById(cellId(clueId))?.focus();
  }

  function addRound() {
    const next = addSecondBoard(sheet);
    const first = next.categories[BOARD_COLUMNS];
    flushSync(() => {
      setSheet(next);
      setSelectedId(first.clues[0].id);
    });
    focusEnd(titleId(first.id));
    // The new board is below the first one. (jsdom can't scroll.)
    document.getElementById(ROUND_2_ID)?.scrollIntoView?.({ block: "start" });
  }

  function removeRound() {
    const next = removeSecondBoard(sheet);
    flushSync(() => {
      setSheet(next);
      if (!findClue(next, selectedId)) setSelectedId(startingClue(next));
      setRemoving(null);
    });
    document.querySelector<HTMLElement>(`#${ROUND_2_ID} button`)?.focus();
  }

  const needed = new Set(gaps.map(({ categoryId, clueId }) => clueId ?? categoryId ?? "title"));
  const goingName =
    removing === null || removing === "round 2" ? "round 2" : categoryName(sheet, removing.id);

  const board = (roundIndex: 0 | 1) => (
    <PackBoard
      key={roundIndex}
      sheet={sheet}
      roundIndex={roundIndex}
      selectedId={open.clue.id}
      needed={needed}
      onChange={setSheet}
      onOpen={openClue}
      onTitle={(id, title) =>
        setSheet(updateCategory(sheet, id, (category) => ({ ...category, title })))
      }
      onTitleDone={({ clues }) =>
        openClue(
          (clues.find(({ prompt, answer }) => !prompt.trim() || !answer.trim()) ?? clues[0]).id,
        )
      }
      pictureTarget={pictureTarget}
    />
  );

  return (
    <div className="ed">
      <div className="ed-main">
        {/* Sticky: only what you need while writing. */}
        <div className="ed-bar">
          {isForLobby ? (
            <button
              type="button"
              className={`btn ${canHost && !dirty && gaps.length === 0 ? "btn--primary" : ""}`}
              aria-label="Back to the lobby"
              disabled={!canHost}
              aria-busy={starting || undefined}
              onClick={host}
            >
              <Icon name="back" /> <span className="ed-bar__more">Back to the lobby</span>
            </button>
          ) : (
            <Link className="btn btn--quiet btn--small" href="/packs" aria-label="Back to my packs">
              <Icon name="back" /> <span className="ed-bar__more">My packs</span>
            </Link>
          )}
          <div className="ed-bar__status" role="status">
            {saving ? (
              <span className="tag">Saving…</span>
            ) : isUploading ? (
              <span className="tag">Uploading picture…</span>
            ) : dirty ? (
              <span className="tag">
                Unsaved <span className="ed-bar__more">changes</span>
              </span>
            ) : storedId !== null ? (
              <span className="tag">
                <Icon name="check" /> Saved
              </span>
            ) : null}
          </div>
          {gaps.length > 0 ? (
            <button
              type="button"
              className="btn num"
              aria-label={`${gaps.length} to go, show the next one`}
              onClick={showNextGap}
            >
              {gaps.length} to go
            </button>
          ) : isForLobby ? null : (
            <button
              type="button"
              className={`btn ${canHost && !dirty ? "btn--primary" : ""}`}
              aria-label="Host a game"
              disabled={!canHost}
              aria-busy={starting || undefined}
              onClick={host}
            >
              <span>
                Host<span className="ed-bar__most"> a game</span>
              </span>
            </button>
          )}
          <button
            type="button"
            className={`btn ${canSave ? "btn--primary" : ""}`}
            disabled={!canSave && !conflictMessage}
            aria-busy={saving || undefined}
            onClick={save}
          >
            Save
          </button>
        </div>

        {conflictMessage || problems.length > 0 ? (
          <div id={TROUBLE_ID} className="ed-trouble" tabIndex={-1}>
            {conflictMessage ? (
              <div className="banner ed-conflict" role="alert">
                <p>
                  <strong>{conflictMessage}</strong> Your edits are still here.
                </p>
                <button
                  type="button"
                  className="btn btn--small"
                  disabled={!isReady}
                  onClick={() => void saveAsNew()}
                >
                  Save as a new pack
                </button>
                {draftConflict ? (
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={saving}
                    onClick={() => setDiscardingDraft(true)}
                  >
                    Discard draft
                  </button>
                ) : null}
              </div>
            ) : null}
            {problems.length > 0 ? (
              <section className="banner banner--bad ed-problems" role="alert">
                <h2>{plural(problems.length, "problem")} to fix</h2>
                <ul>
                  {problems.slice(0, 12).map(({ spot, message }, i) => (
                    <li key={i}>
                      <button type="button" onClick={() => show(spot)}>
                        {describeSpot(spot, sheet)}
                      </button>
                      : {message}
                    </li>
                  ))}
                  {problems.length > 12 ? <li>…and {problems.length - 12} more.</li> : null}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}

        <div className="ed-pack" inert={starting}>
          <div className="ed-head">
            <h1 className="sr-only">{storedId === null ? "New pack" : "Edit pack"}</h1>
            <GrowingField
              oneLine
              id={PACK_TITLE_ID}
              className="ed-inline ed-title"
              data-needed={needed.has("title") || undefined}
              aria-label="Pack title"
              placeholder="Pack title"
              maxLength={120}
              value={sheet.title}
              onValue={(title) => setSheet({ ...sheet, title })}
              onDone={() => openCategory(sheet.categories[0])}
            />
            <GrowingField
              oneLine
              className="ed-inline ed-description"
              aria-label="Description"
              placeholder="Description (optional)"
              maxLength={1000}
              value={sheet.description ?? ""}
              onValue={(description) => setSheet({ ...sheet, description })}
              onDone={() => openCategory(sheet.categories[0])}
            />
          </div>

          {board(0)}
          {hasRound2 || started > 0 ? (
            <div id={ROUND_2_ID} className="row ed-round-2" style={phoneOrder(BOARD_COLUMNS - 0.4)}>
              {hasRound2 ? (
                <>
                  {missing > 0 ? (
                    <span>Round 2 needs {plural(missing, "more category", "more categories")}</span>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--small btn--quiet"
                    onClick={() => askToRemove("round 2")}
                  >
                    Remove round 2
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn" disabled={missing > 0} onClick={addRound}>
                    <Icon name="plus" /> Add round 2
                  </button>
                  {missing > 0 ? (
                    <span>{plural(missing, "more category", "more categories")} first</span>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          {hasRound2 ? board(1) : null}
        </div>
      </div>

      <CluePanel
        sheet={sheet}
        open={open}
        problem={problems.find(({ spot }) => spot.clueId === open.clue.id)?.message}
        uploading={uploading.has(open.clue.id)}
        locked={starting}
        onText={({ alt, ...text }) =>
          setSheet(
            updateClue(sheet, open.clue.id, ({ picture }) =>
              alt !== undefined && picture ? { picture: { ...picture, alt } } : text,
            ),
          )
        }
        onMoveClue={(to) => setSheet(swapClues(sheet, open.category.id, open.row, to))}
        onNext={nextId ? showNextClue : null}
        onEscape={() => openClue(open.clue.id, "cell")}
        onPicture={(file) => void attachPicture(open.clue.id, file)}
        onRemovePicture={() => removePicture(open.clue.id)}
        onMoveCategory={(to) => setSheet(moveCategory(sheet, open.column, to))}
        onRemoveCategory={() => askToRemove(open.category)}
        pictureTarget={pictureTarget(open.clue.id)}
      />

      <ConfirmDialog
        open={discardingDraft}
        title="Discard your unsaved draft?"
        description="The saved pack opens instead."
        confirmLabel="Discard draft"
        cancelLabel="Keep editing"
        onCancel={() => setDiscardingDraft(false)}
        onConfirm={() => {
          replaceWith(initial);
          setSaved(atStart.saved);
          setDraftConflict(null);
          setDiscardingDraft(false);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${goingName}?`}
        description={
          removing === "round 2" ? "Its categories and clues go too." : "Its clues go too."
        }
        confirmLabel={removing === "round 2" ? "Remove round 2" : "Remove category"}
        cancelLabel="Keep it"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove(removing);
        }}
      />
      <Dialog
        open={guard.pendingHref !== null && !saving}
        onClose={guard.cancel}
        title="Save before you leave?"
        footer={
          <>
            {/* The browser puts the focus on the first button, so that is one that loses nothing.
                Not `autoFocus`: this one can also come in later, when a picture is uploaded. */}
            {canSave ? (
              <button type="button" className="btn btn--primary" onClick={save}>
                Save and leave
              </button>
            ) : null}
            <button type="button" className="btn" onClick={guard.cancel}>
              Stay
            </button>
            <button
              type="button"
              className="btn btn--bad"
              onClick={() => {
                const href = guard.pendingHref;
                guard.cancel();
                // The next page can take a moment. An upload that ends before it would be a new draft.
                dropUploads();
                if (draftKey) clearStoredDraft(draftKey);
                if (href) onNavigate(href);
              }}
            >
              Leave without saving
            </button>
          </>
        }
      />
      {/* No way to dismiss it: Escape or a stray click shouldn't decide the fate of someone's work. */}
      <Dialog
        open={storedDraft !== null}
        onClose={() => {}}
        title="Restore your unsaved edits?"
        description="You left this pack with changes that weren’t saved."
        footer={
          <>
            {/* First on purpose: opening a dialog focuses its first button, so Enter keeps the work. */}
            <button
              type="button"
              className="btn btn--primary"
              autoFocus
              onClick={() => {
                if (!storedDraft) return;
                replaceWith(storedDraft.pack);
                if (savedUpdatedAt !== null && storedDraft.baseUpdatedAt !== savedUpdatedAt) {
                  setDraftConflict({ baseUpdatedAt: storedDraft.baseUpdatedAt });
                }
                setStoredDraft(null);
              }}
            >
              Restore
            </button>
            <button
              type="button"
              className="btn btn--bad"
              onClick={() => {
                if (draftKey) clearStoredDraft(draftKey);
                setStoredDraft(null);
              }}
            >
              Discard
            </button>
          </>
        }
      />
    </div>
  );
}

/** What the server has, or null while that isn't certain. And what this tab kept that is different. */
function compareWithDraft(sheet: QuestionPack, updatedAt: string | null, draftKey?: string) {
  const content = contentOf(sheet);
  const draft = draftKey ? readStoredDraft(draftKey) : null;
  const isCertain = !draftKey || updatedAt === null || !isSaveMissing(draftKey, updatedAt);
  return {
    saved: isCertain ? content : null,
    storedDraft: draft && contentOf(openPack(draft.pack)) !== content ? draft : null,
  };
}

/** An unfinished pack opens where its author stopped. */
function startingClue(sheet: QuestionPack): string {
  const gap = gapsIn(sheet).find(({ categoryId }) => categoryId);
  const category = sheet.categories.find(({ id }) => id === gap?.categoryId) ?? sheet.categories[0];
  return gap?.clueId ?? category.clues[0].id;
}

const isTouchScreen = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

/** Wherever on the board somebody is, they see what is in the way. (jsdom can't scroll.) */
function showTrouble() {
  const trouble = document.getElementById(TROUBLE_ID);
  trouble?.focus({ preventScroll: true });
  trouble?.scrollIntoView?.({ block: "start" });
}

/** The text field that has the cursor. */
const currentField = () => document.activeElement?.closest("input, textarea") ?? null;

/** Puts the cursor behind what is already written. */
function focusEnd(id: string) {
  const field = document.getElementById(id);
  if (!(field instanceof HTMLTextAreaElement)) return;
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}

function locate(errors: readonly ValidationError[], sheet: QuestionPack): Problem[] {
  const saved = packForSave(sheet);
  return errors.map(({ path, message }) => ({
    spot: spotAt(path, saved, sheet),
    message: friendlyMessage(message),
  }));
}
