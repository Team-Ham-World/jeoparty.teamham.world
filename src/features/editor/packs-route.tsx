"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { copyTitle, type QuestionPack } from "@/features/content";
import {
  ApiError,
  createPack,
  createRoom,
  deletePack,
  duplicatePack,
  errorMessage,
  getPack,
  listPacks,
  logout,
  updatePack,
  uploadPicture,
} from "@/features/network/client/api";
import { ROOM_CODE_PATTERN, type PackSummary, type SessionInfo } from "@/features/network/protocol";
import { ConfirmDialog } from "@/features/ui/dialog";
import { plural } from "@/features/ui/format";
import { ErrorNotice, LoadingNotice, PageHeader, SignInNotice } from "@/features/ui/page-chrome";
import { useSession } from "@/features/ui/session";
import { ToastProvider, useToast } from "@/features/ui/toasts";
import { useIsOpen } from "@/features/ui/use-is-open";
import { moveStoredDraft, noteSave, packDraftKey, readStoredDraft } from "./pack-autosave";
import { blankPack } from "./pack-draft";
import { PackEditor } from "./pack-editor";
import { downloadPack, readPackFile, withoutPictures } from "./pack-file";
import { IMPORTING, MY_PACKS_ID, PacksList } from "./packs-list";

type SignedIn = Extract<SessionInfo, { signedIn: true }>;

/**
 * Every change to a pack that is still on its way to the server: a save, an import, a copy or a
 * deletion. Nothing holds up the browser's Back, so its page can be closed by now. Then the page
 * after it waits too: only the answer says what the server has, and which pack the edits typed
 * meanwhile belong to.
 */
let changesUnderWay: Promise<void> | null = null;

function othersWaitFor<T>(change: Promise<T>): Promise<T> {
  const all = Promise.allSettled([changesUnderWay, change]).then(() => {
    if (changesUnderWay === all) changesUnderWay = null;
  });
  changesUnderWay = all;
  return change;
}

/** Session gate shared by the pack pages. */
function WithSession({
  returnTo,
  children,
}: {
  returnTo: string;
  children: (session: SignedIn) => React.ReactNode;
}) {
  const session = useSession();
  const { reload } = session;

  // The browser can keep a page that was left, and show it again just as it was. Another page of
  // this tab may have written since, so this one starts over, before anything in it can go on.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) flushSync(reload);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [reload]);

  if (session.status === "loading") return <LoadingNotice />;
  if (session.status === "error")
    return (
      <ErrorNotice title="Can’t reach the quiz server" body={session.message} onRetry={reload} />
    );
  if (!session.session.signedIn) {
    const lobby = lobbyIn(window.location.search);
    return (
      <SignInNotice
        returnTo={lobby ? `${returnTo}?room=${lobby}` : returnTo}
        authMode={session.session.authMode}
        title="Sign in to edit packs"
        body="Your packs are saved to your HAM account."
      />
    );
  }
  const signed = session.session;
  const signOut = async () => {
    try {
      await logout(signed.csrfToken);
    } finally {
      reload();
    }
  };
  return (
    <ToastProvider>
      <PageHeader session={signed} onSignOut={signOut} />
      {children(signed)}
    </ToastProvider>
  );
}

export function PacksRoute() {
  return (
    <WithSession returnTo="/packs">
      {(session) => <PacksPage key={session.user.id} csrf={session.csrfToken} />}
    </WithSession>
  );
}

function PacksPage({ csrf }: { csrf: string }) {
  const router = useRouter();
  const isOpen = useIsOpen();
  const toast = useToast();
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // An imported pack without the pictures the server doesn't have, and the clues they belonged to.
  const [stripped, setStripped] = useState<{ pack: QuestionPack; clues: string[] } | null>(null);

  const load = useCallback(() => {
    Promise.resolve(changesUnderWay)
      .then(listPacks)
      .then(
        (list) => {
          setPacks(list);
          setError(null);
        },
        (e: unknown) => setError(errorMessage(e)),
      );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !packs) return <ErrorNotice title="Can’t load packs" body={error} onRetry={load} />;
  if (!packs) return <LoadingNotice label="Loading packs" />;

  /** One thing at a time. An action that returns an address opens that page, and stays busy until then. */
  async function run(id: string, action: () => Promise<string | void>) {
    const pressed = document.activeElement;
    setBusyId(id);
    try {
      const href = await action();
      if (href) return isOpen.current && router.push(href);
    } catch (e) {
      toast(errorMessage(e));
    }
    flushSync(() => setBusyId(null));
    keepFocus(pressed);
  }

  /** The button that was pressed was off meanwhile, so it lost the focus. It may be gone, with its pack. */
  function keepFocus(pressed: Element | null = null) {
    const isLost = () => document.activeElement === document.body;
    if (isLost() && pressed instanceof HTMLElement) pressed.focus();
    if (isLost()) document.getElementById(MY_PACKS_ID)?.focus();
  }

  /** Always a new pack, whatever the file says its id is. So it can be the second one of that name. */
  async function importFile(file: File): Promise<string | void> {
    const read = await readPackFile(file);
    // The pages opened since didn't wait for this one, so it mustn't change anything any more.
    if (!isOpen.current) return;
    if ("problem" in read) return toast(read.problem);
    const { pack } = read;
    const isTaken = packs?.some(
      ({ source, title }) => source === "mine" && title.trim() === pack.title.trim(),
    );
    return importPack(isTaken ? { ...pack, title: copyTitle(pack.title) } : pack);
  }

  async function importPack(pack: QuestionPack): Promise<string | void> {
    try {
      return `/packs/${(await othersWaitFor(createPack(csrf, pack))).id}`;
    } catch (e) {
      const rest = withoutPictures(pack, e instanceof ApiError ? e.validationErrors : []);
      if (rest.clues.length === 0) throw e;
      setStripped(rest);
    }
  }

  return (
    <main id="main-content" className="page">
      <PacksList
        packs={packs}
        busyId={busyId}
        onImport={(file) => run(IMPORTING, () => importFile(file))}
        onHost={(id) =>
          run(id, async () => {
            const { code } = await createRoom(csrf, { packId: id });
            return `/host/${code}`;
          })
        }
        onDuplicate={(id) =>
          run(id, async () => {
            const copy = await othersWaitFor(duplicatePack(csrf, id));
            return `/packs/${copy.id}`;
          })
        }
        onExport={(id) => run(id, async () => downloadPack((await getPack(id)).pack))}
        onDelete={(id) =>
          run(id, async () => {
            await othersWaitFor(deletePack(csrf, id));
            setPacks((current) => current?.filter((pack) => pack.id !== id) ?? null);
          })
        }
      />
      <ConfirmDialog
        open={stripped !== null}
        title={`Import without ${plural(stripped?.clues.length ?? 0, "picture")}?`}
        description={`Not found: ${shortList(stripped?.clues ?? [])}`}
        confirmLabel="Import"
        tone="primary"
        onCancel={() => {
          flushSync(() => setStripped(null));
          keepFocus();
        }}
        onConfirm={() => {
          if (stripped) void run(IMPORTING, () => importPack(stripped.pack));
          setStripped(null);
        }}
      />
    </main>
  );
}

/** "Famous Barns for 200 · Mud for 400 · Mud for 600 · 9 more" */
function shortList(items: string[]): string {
  const shown = items.length > 4 ? [...items.slice(0, 3), `${items.length - 3} more`] : items;
  return shown.join(" · ");
}

export function PackEditorRoute() {
  const pathname = usePathname();
  return (
    <WithSession returnTo={pathname}>
      {(session) => (
        <EditorPage
          key={session.user.id}
          pathname={pathname}
          csrf={session.csrfToken}
          accountId={session.user.id}
        />
      )}
    </WithSession>
  );
}

/** The lobby that "Edit" was pressed in, or null. It opens the editor in a tab of its own. */
function lobbyIn(search: string): string | null {
  const code = new URLSearchParams(search).get("room") ?? "";
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

/** The pack in the address, or null for "/packs/new". */
function packIdIn(pathname: string): string | null {
  const id = decodeURIComponent(pathname.split("/")[2] ?? "new");
  return id === "new" ? null : id;
}

type EditorState =
  | { status: "loading" }
  | { status: "ready"; pack: QuestionPack; stored: { id: string; updatedAt: string } | null }
  | { status: "error"; message: string };

const newPack = (): EditorState => ({ status: "ready", pack: blankPack(), stored: null });

function EditorPage({
  pathname,
  csrf,
  accountId,
}: {
  pathname: string;
  csrf: string;
  accountId: string;
}) {
  const router = useRouter();
  const isOpen = useIsOpen();
  // Read once. The first save of a new pack changes the address to /packs/ID, but not the page:
  // whoever is writing just goes on. (Coming back to that address later opens the saved pack.)
  const [openedId] = useState(() => packIdIn(pathname));
  const [lobby] = useState(() => lobbyIn(window.location.search));
  const [state, setState] = useState<EditorState>(() =>
    openedId || changesUnderWay ? { status: "loading" } : newPack(),
  );
  const isLoading = state.status === "loading";

  useEffect(() => {
    if (!isLoading) return;
    let cancelled = false;
    async function open(): Promise<EditorState> {
      await changesUnderWay;
      if (!openedId) return newPack();
      try {
        const { id, pack, updatedAt } = await getPack(openedId);
        return { status: "ready", pack, stored: { id, updatedAt } };
      } catch (e) {
        // Deleted since. Edits to it that are still in this tab can become a new pack.
        const isDeleted = e instanceof ApiError && e.code === "notFound";
        const hasDraft = readStoredDraft(packDraftKey(accountId, openedId)) !== null;
        return isDeleted && hasDraft ? newPack() : { status: "error", message: errorMessage(e) };
      }
    }
    void open().then((opened) => {
      if (!cancelled) setState(opened);
    });
    return () => {
      cancelled = true;
    };
  }, [isLoading, openedId, accountId]);

  if (state.status === "loading") return <LoadingNotice label="Opening pack" />;
  if (state.status === "error")
    return <ErrorNotice title="Can’t open this pack" body={state.message} />;

  const { stored } = state;
  const draftKey = packDraftKey(accountId, stored?.id ?? openedId);

  /** Into the open pack, or with a `newTitle` into a second one. */
  async function send(pack: QuestionPack, newTitle?: string) {
    const title = newTitle ?? pack.title;
    const replaced = newTitle === undefined ? stored : null;
    if (replaced) noteSave(draftKey, replaced.updatedAt);
    const { id, updatedAt } = replaced
      ? await updatePack(csrf, replaced.id, pack, replaced.updatedAt)
      : await createPack(csrf, { ...pack, title });
    moveStoredDraft(draftKey, packDraftKey(accountId, id), pack, { title, updatedAt });
    return { id, updatedAt };
  }

  return (
    <main id="main-content" className="page">
      <PackEditor
        initial={state.pack}
        storedId={stored?.id ?? null}
        savedUpdatedAt={stored?.updatedAt}
        draftKey={draftKey}
        onNavigate={(href) => router.push(href)}
        onUploadPicture={async (jpeg) => (await uploadPicture(csrf, jpeg)).id}
        isForLobby={lobby !== null}
        onHost={async (packId) => {
          if (!isOpen.current) return;
          if (lobby) {
            // The lobby is still open in the tab this one came from. Some browsers keep this one.
            window.close();
            if (!window.closed) router.push(`/host/${lobby}`);
            return;
          }
          const { code } = await createRoom(csrf, { packId });
          if (isOpen.current) router.push(`/host/${code}`);
        }}
        onSave={async (pack, newTitle) => {
          const saved = await othersWaitFor(send(pack, newTitle));
          setState({ ...state, stored: saved });
          // Only while this is still the page at that address. "?room=CODE" stays in it.
          const { location, history } = window;
          if (saved.id !== stored?.id && isOpen.current && location.pathname === pathname) {
            const address = `/packs/${encodeURIComponent(saved.id)}`;
            history.replaceState(null, "", address + location.search);
          }
          return saved.id;
        }}
      />
    </main>
  );
}
