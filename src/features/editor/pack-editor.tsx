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
  type PictureId,
  type QuestionPack,
  type ValidationError,
} from "@/features/content";
import { ConfirmDialog, Dialog } from "@/features/ui/dialog";
import { plural } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { useToast } from "@/features/ui/toasts";
import { ClueDialog } from "./clue-dialog";
import { currentField, focusEnd, isTouchScreen } from "./fields";
import { GrowingField } from "./growing-field";
import { growFrom, rearrange } from "./motion";
import {
  clearStoredDraft,
  isSaveMissing,
  readStoredDraft,
  writeStoredDraft,
} from "./pack-autosave";
import { FinalBoard, RoundBoard, focusTile, tileId, titleId } from "./pack-board";
import {
  addRound,
  clueOrder,
  contentOf,
  describeSpot,
  findClue,
  gapsIn,
  moveClue,
  openPack,
  packForSave,
  paysAsShown,
  removeRound2,
  renameRound,
  retitled,
  roundName,
  spotAt,
  tabOf,
  updateClue,
  type Sheet,
  type Spot,
  type Tab,
} from "./pack-draft";
import { friendlyMessage } from "./pack-file";
import { PackTabs, boardProps, focusTab } from "./pack-tabs";
import { firstImageFile, storePicture } from "./picture-field";
import { useStrayPressGuard } from "./use-stray-press-guard";
import { useUnsavedGuard } from "./use-unsaved-guard";

const PACK_TITLE_ID = "ed-title";
/** Everything that keeps the pack from being saved, above the board. */
const TROUBLE_ID = "ed-trouble";
/** Then there is nothing left to save to. */
const DELETED = "This pack has been deleted.";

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

/** The pack, and the last thing that was removed for as long as its author changes nothing else. */
interface Work {
  sheet: Sheet;
  removal: Removal | null;
}

interface Removal {
  /** "Famous Barns" */
  what: string;
  before: Sheet;
  tab: Tab;
}

/**
 * The pack editor: one round at a time, as the board it will be. A clue opens in a dialog, out of
 * its box. A pack can be saved at any time. "4 to go" counts what it still needs before it can be
 * played, and pressing it goes there.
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
  const [{ sheet, removal }, setWork] = useState<Work>(() => ({
    sheet: openPack(initial),
    removal: null,
  }));
  const [atStart] = useState(() => compareWithDraft(sheet, savedUpdatedAt, draftKey));
  // What the server has. Null while that isn't certain: a save that failed, or whose page was left,
  // may get there all the same. Then the pack counts as unsaved until the next save goes through.
  const [saved, setSaved] = useState(atStart.saved);
  const gaps = useMemo(() => gapsIn(sheet), [sheet]);
  const [tab, setTab] = useState<Tab>(() => startingTab(sheet));
  /** The clue in the dialog. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** What went wrong while the dialog is open, which would cover any message on the page. */
  const [mishap, setMishap] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problem[]>(() => locate(initialErrors, sheet));
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [saveConflict, setSaveConflict] = useState<string | null>(null);
  const [draftConflict, setDraftConflict] = useState<{ baseUpdatedAt: string | null } | null>(null);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  // Unsaved work from an earlier visit, waiting for the author to restore or discard it.
  const [storedDraft, setStoredDraft] = useState(atStart.storedDraft);
  const lastGap = useRef<Spot | null>(null);
  // Where the author is by now, for when the server answers.
  const latest = useRef({ sheet, openId });
  useEffect(() => {
    latest.current = { sheet, openId };
  }, [sheet, openId]);
  const pictureActionCount = useRef(0);
  const latestPictureAction = useRef(new Map<string, number>());
  const [uploading, setUploading] = useState<ReadonlySet<string>>(() => new Set());

  const dirty = contentOf(sheet) !== saved;
  // The clue can be gone by now, with its category.
  const isUploading = [...uploading].some((clueId) => findClue(sheet, clueId));
  const found = openId ? findClue(sheet, openId) : null;
  const baseUpdatedAt = draftConflict ? draftConflict.baseUpdatedAt : savedUpdatedAt;
  const conflictMessage = draftConflict
    ? draftConflict.baseUpdatedAt === null
      ? "The saved version for this draft is unknown."
      : "This pack changed elsewhere after you started this draft."
    : saveConflict;
  const isReady = !saving && !starting && !storedDraft && !isUploading;
  const canSave = dirty && isReady && !conflictMessage;
  const canHost = isReady && (dirty ? canSave : storedId !== null);
  // During a save the server is getting another version, even if this one is the last saved one again.
  const isUnsaved = dirty || saving || isUploading;
  const guard = useUnsavedGuard(isUnsaved);
  const strayPressGuard = useStrayPressGuard();

  // Browser Back and Sign out leave this page with no warning, so keep every change.
  // `saved` is a dependency so edits typed during a save are stored again afterwards.
  useEffect(() => {
    if (!draftKey || storedDraft) return; // Don't overwrite a draft still awaiting a decision.
    if (dirty || saving) writeStoredDraft(draftKey, packForSave(sheet), baseUpdatedAt);
    else clearStoredDraft(draftKey);
  }, [draftKey, storedDraft, dirty, saving, sheet, saved, baseUpdatedAt]);

  // The cursor starts at the first thing that is missing, once the question about an earlier draft
  // is answered. Not on a touch screen, where that would bring up the keyboard.
  const onOpened = useEffectEvent(() => {
    if (conflictMessage) return showTrouble();
    if (gaps.length === 0 || storedDraft || isTouchScreen()) return;
    const [{ categoryId, clueId }] = gaps;
    if (clueId) focusTile(clueId);
    else focusEnd(categoryId ? titleId(categoryId) : PACK_TITLE_ID);
  });
  useEffect(() => onOpened(), [storedDraft]);

  // A link pressed during a save waits for it, and is followed if that saved everything.
  const onSaved = useEffectEvent(() => {
    if (guard.pendingHref && !isUnsaved) onNavigate(guard.pendingHref);
  });
  useEffect(() => onSaved(), [saved, saving]);

  /** Whatever the author does. */
  function change(next: Sheet) {
    setWork({ sheet: next, removal: null });
  }

  /** What arrives by itself, like an uploaded picture. What Undo brings back has it as well. */
  function mergeIn(update: (sheet: Sheet) => Sheet) {
    setWork(({ sheet, removal }) => ({
      sheet: update(sheet),
      removal: removal && { ...removal, before: update(removal.before) },
    }));
  }

  /** Goes on with another version of the pack: the draft, or what the server has. */
  function replaceWith(pack: QuestionPack) {
    const next = openPack(pack);
    dropUploads();
    change(next);
    setTab(startingTab(next));
    setProblems([]);
  }

  // ------------------------------------------------------------- moving around

  /** The line under the tab slides over to the next one. */
  function showTab(next: Tab) {
    if (next === tab) return;
    const line = () => document.querySelector(".ed-tab__line");
    const before = line()?.getBoundingClientRect();
    flushSync(() => setTab(next));
    const after = line();
    if (before && after) growFrom(after, before);
  }

  function openClue(clueId: string) {
    const tile = document.getElementById(tileId(clueId));
    tile?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    // Right away, because a phone only brings up its keyboard while it is being tapped.
    flushSync(() => {
      setMishap(null);
      setOpenId(clueId);
    });
  }

  function closeClue() {
    flushSync(() => setOpenId(null));
    if (found) focusTile(found.clue.id);
  }

  function show(spot: Spot) {
    const { categoryId, clueId } = spot;
    showTab(tabOf(spot, sheet) ?? tab);
    if (clueId) openClue(clueId);
    else focusEnd(categoryId ? titleId(categoryId) : PACK_TITLE_ID);
  }

  /** Pressing it again without writing anything moves on to the next gap. */
  function showNextGap() {
    const last = gaps.findIndex(
      ({ categoryId, clueId }) =>
        categoryId === lastGap.current?.categoryId && clueId === lastGap.current.clueId,
    );
    const next = gaps[(last + 1) % gaps.length];
    lastGap.current = next;
    show(next);
  }

  /** From the words above the board to the first name on it. */
  function goToBoard() {
    const round = tab === "final" ? 0 : tab;
    showTab(round);
    focusEnd(titleId(sheet.rounds[round].categories[0].id));
  }

  /** Wherever somebody is, they see what is in the way. */
  function goToTrouble() {
    flushSync(() => setOpenId(null));
    showTrouble();
  }

  const order = clueOrder(sheet, tab);
  const nextId = openId ? order[order.indexOf(openId) + 1] : undefined;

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
      const isElsewhere = latest.current.openId !== openId || (now !== null && now !== field);
      if (latest.current.sheet === pack && !isElsewhere) goToTrouble();
    }

    const candidate = packForSave(pack);
    const local = validatePackDraft(candidate);
    if (!local.ok) {
      stop(() => setProblems(locate(local.errors, pack)));
      return null;
    }
    setSaving(true);
    setProblems([]);
    setMishap(null);
    try {
      const id = await onSave(candidate, newTitle);
      // Right away: "Back to the lobby" closes the tab next, and the browser would ask about changes
      // for as long as the page says there are some.
      flushSync(() => {
        if (isCopy) mergeIn((current) => retitled(current, pack.title, newTitle));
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
        say(message);
      }
      return null;
    } finally {
      setSaving(false);
    }
  }

  /** In the dialog while that is open, because it covers the messages on the page. */
  function say(message: string) {
    if (latest.current.openId) setMishap(message);
    else toast(message);
  }

  async function save(): Promise<string | null> {
    // It would only fail again. The way out is above the board, which can be far up.
    if (conflictMessage) goToTrouble();
    return canSave ? store() : null;
  }

  const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    // Wherever the cursor is: the browser's own "Save page" is no use here.
    if (key === "s") {
      event.preventDefault();
      void save();
    }
    // In a field the browser takes back what was typed there.
    if (key === "z" && !event.shiftKey && removal && !starting && !openId && !currentField()) {
      event.preventDefault();
      takeBack(removal);
    }
  });
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent) => onShortcut(event);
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
    setMishap(null);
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
      // Right away, so that whatever its author does next is done to the pack that has it.
      if (isLatest())
        flushSync(() =>
          mergeIn((current) =>
            updateClue(current, clueId, ({ picture }) => ({
              picture: { id, alt: picture?.alt ?? "" },
            })),
          ),
        );
    } catch (error) {
      if (isLatest())
        say(error instanceof Error ? error.message : "Couldn’t add the picture. Try again.");
    } finally {
      if (isLatest()) markUploading(clueId, false);
    }
  }

  function removePicture(clueId: string) {
    startPictureAction(clueId);
    markUploading(clueId, false);
    change(updateClue(sheet, clueId, () => ({ picture: undefined })));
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
        void attachPicture(clueId, file);
      },
    };
  }

  // ------------------------------------------------------- removing, and taking it back

  function remove(what: string, after: Sheet, nextTab: Tab = tab) {
    rearrange(() => {
      setWork({ sheet: after, removal: { what, before: sheet, tab } });
      setTab(nextTab);
    });
  }

  function takeBack({ before, tab: where }: Removal) {
    rearrange(() => {
      change(before);
      setTab(where);
    });
    focusTab(where);
  }

  function removeRound() {
    remove(roundName(sheet.rounds[1], 1), removeRound2(sheet), 0);
    focusTab(0);
  }

  function addRound2() {
    const next = addRound(sheet);
    change(next);
    showTab(1);
    focusEnd(titleId(next.rounds[1].categories[0].id));
  }

  const isThere = ({ spot }: Problem) =>
    spot.clueId ? findClue(sheet, spot.clueId) : !spot.categoryId || tabOf(spot, sheet) !== null;
  const shownProblems = problems.filter(isThere);
  const boardParts = { sheet, onOpen: openClue, pictureTarget };

  return (
    <div
      className="ed"
      {...strayPressGuard}
      // Safari's own Undo still writes in a locked field.
      onChangeCapture={(event) => {
        if (starting) event.stopPropagation();
      }}
    >
      <div className="ed-top">
        {isForLobby ? null : (
          <Link className="btn btn--quiet ed-back" href="/packs" aria-label="Back to my packs">
            <Icon name="back" />
          </Link>
        )}
        <div className="ed-words" inert={starting}>
          <h1 className="sr-only">{storedId === null ? "New pack" : "Edit pack"}</h1>
          <GrowingField
            oneLine
            id={PACK_TITLE_ID}
            className="ed-title"
            aria-label="Pack title"
            placeholder="Pack title"
            maxLength={120}
            value={sheet.title}
            onValue={(title) => change({ ...sheet, title })}
            onDone={goToBoard}
          />
          <GrowingField
            oneLine
            className="ed-description"
            aria-label="Description"
            placeholder="Description (optional)"
            maxLength={1000}
            value={sheet.description}
            onValue={(description) => change({ ...sheet, description })}
            onDone={goToBoard}
          />
        </div>
        <div className="ed-actions">
          {gaps.length > 0 ? (
            <button
              type="button"
              className="btn btn--quiet num"
              aria-label={`${gaps.length} to go, show the next one`}
              disabled={starting}
              onClick={showNextGap}
            >
              {gaps.length} to go <Icon name="next" />
            </button>
          ) : null}
          {isForLobby || gaps.length === 0 ? (
            <button
              type="button"
              className={`btn ${canHost && !dirty && gaps.length === 0 ? "btn--primary" : ""}`}
              disabled={!canHost}
              aria-busy={starting || undefined}
              onClick={host}
            >
              {isForLobby ? "Back to the lobby" : "Host a game"}
            </button>
          ) : null}
          <button
            type="button"
            className={`btn ${canSave ? "btn--primary" : dirty ? "" : "btn--quiet"}`}
            disabled={!canSave && !conflictMessage}
            aria-busy={saving || undefined}
            onClick={save}
          >
            {saving
              ? "Saving…"
              : isUploading
                ? "Uploading picture…"
                : dirty || storedId === null
                  ? "Save"
                  : "Saved"}
          </button>
          <span className="sr-only ed-status" role="status">
            {saving
              ? "Saving…"
              : isUploading
                ? "Uploading picture…"
                : dirty
                  ? "Unsaved changes"
                  : storedId !== null
                    ? "Saved"
                    : null}
          </span>
        </div>
      </div>

      {conflictMessage || shownProblems.length > 0 ? (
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
          {shownProblems.length > 0 ? (
            <section className="banner banner--bad ed-problems" role="alert">
              <h2>{plural(shownProblems.length, "problem")} to fix</h2>
              <ul>
                {shownProblems.slice(0, 12).map(({ spot, message }, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => show(spot)}>
                      {describeSpot(spot, sheet)}
                    </button>
                    : {message}
                  </li>
                ))}
                {shownProblems.length > 12 ? <li>…and {shownProblems.length - 12} more.</li> : null}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      <div className="ed-pack" inert={starting}>
        <PackTabs
          sheet={sheet}
          gaps={gaps}
          tab={tab}
          onTab={showTab}
          onRename={(round, title) => change(renameRound(sheet, round, title))}
          onAddRound={addRound2}
          onRemoveRound={removeRound}
        >
          <div className="ed-undo" role="status">
            {removal ? (
              <>
                <span>
                  <b>{removal.what}</b> removed
                </span>
                <button type="button" onClick={() => takeBack(removal)}>
                  Undo
                </button>
              </>
            ) : null}
          </div>
        </PackTabs>
        <div key={tab} className="ed-view" {...boardProps(sheet, tab)}>
          {tab === "final" ? (
            <FinalBoard {...boardParts} />
          ) : (
            <RoundBoard {...boardParts} roundIndex={tab} onChange={change} onRemove={remove} />
          )}
        </div>
      </div>

      {found ? (
        <ClueDialog
          sheet={sheet}
          found={found}
          problem={mishap ?? problems.find(({ spot }) => spot.clueId === found.clue.id)?.message}
          uploading={uploading.has(found.clue.id)}
          onText={({ alt, ...text }) =>
            change(
              updateClue(sheet, found.clue.id, ({ picture }) =>
                alt !== undefined && picture ? { picture: { ...picture, alt } } : text,
              ),
            )
          }
          onMove={(to) => {
            if (found.row !== "final") change(moveClue(sheet, found, found.row, to));
          }}
          onNext={nextId ? () => openClue(nextId) : null}
          onClose={closeClue}
          onPicture={(file) => void attachPicture(found.clue.id, file)}
          onRemovePicture={() => removePicture(found.clue.id)}
          pictureTarget={pictureTarget(found.clue.id)}
        />
      ) : null}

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

/**
 * What the server has, or null while that isn't certain. And what this tab kept that is different.
 * Where a game would pay something else than the board shows, the board isn't what the server has.
 */
function compareWithDraft(sheet: Sheet, updatedAt: string | null, draftKey?: string) {
  const content = contentOf(sheet);
  const isCertain = !draftKey || updatedAt === null || !isSaveMissing(draftKey, updatedAt);
  const draft = draftKey ? readStoredDraft(draftKey) : null;
  const edits = draft && openPack(draft.pack);
  // One from an older editor can have a change that no row shows. That is for its author to decide.
  const isDifferent = edits && (contentOf(edits) !== content || !paysAsShown(edits));
  return {
    saved: isCertain && paysAsShown(sheet) ? content : null,
    storedDraft: isDifferent ? draft : null,
  };
}

/** An unfinished pack opens where its author stopped. */
function startingTab(sheet: Sheet): Tab {
  const gap = gapsIn(sheet).find(({ categoryId }) => categoryId);
  return (gap && tabOf(gap, sheet)) ?? 0;
}

function showTrouble() {
  const trouble = document.getElementById(TROUBLE_ID);
  trouble?.focus({ preventScroll: true });
  trouble?.scrollIntoView?.({ block: "nearest" }); // jsdom can't scroll.
}

function locate(errors: readonly ValidationError[], sheet: Sheet): Problem[] {
  return errors.map(({ path, message }) => ({
    spot: spotAt(path, sheet),
    message: friendlyMessage(message),
  }));
}
