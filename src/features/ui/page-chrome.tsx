"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { AuthMode, SessionInfo } from "@/features/network/protocol";
import { loginUrl } from "@/features/network/client/api";
import { FixtureTag, Lockup } from "./brand";

/** Plain words for the `auth_error` code the sign-in callback adds to the return address. */
function authErrorMessage(code: string): string {
  if (code === "denied") return "Sign-in was cancelled.";
  if (code === "expired") return "That sign-in took too long. Try again.";
  return "We couldn’t finish signing you in. Try again.";
}

/**
 * Why the last sign-in failed, or null. Read after mount so the server and
 * first client render match, then dropped from the address so a reload or a
 * shared link doesn't repeat it.
 */
export function useAuthErrorMessage(): string | null {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("auth_error");
    if (code === null) return;
    url.searchParams.delete("auth_error");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A one-time read of the address, which only exists after mount.
    setMessage(authErrorMessage(code));
  }, []);

  return message;
}

/** Top bar for the pages outside a game (home, packs, sign-in). */
export function PageHeader({
  session,
  onSignOut,
  seat,
  children,
}: {
  session?: SessionInfo | null;
  onSignOut?: () => void;
  /** Whose color the bar stands on, if anyone's. */
  seat?: number;
  children?: ReactNode;
}) {
  return (
    <header className={`topbar ${seat ? "on-seat" : ""}`} data-seat={seat}>
      <Lockup href="/" />
      <div className="topbar__mid">{children}</div>
      <div className="topbar__end">
        {session?.authMode === "fixture" ? <FixtureTag /> : null}
        {session?.signedIn ? (
          <>
            <Link className="btn btn--quiet btn--small" href="/packs">
              My packs
            </Link>
            <span className="account name" title="Signed in with HAM">
              {session.user.name}
            </span>
            {onSignOut ? (
              <button type="button" className="btn btn--small" onClick={onSignOut}>
                Sign out
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </header>
  );
}

/**
 * Frame for a full-screen notice: loading, sign-in, errors, closed rooms. The
 * same top bar as the other pages (lockup only), a narrow column for the
 * message, and the six seats along the bottom edge. Those move while we wait
 * and are dark when something is over or went wrong.
 */
export function NoticeShell({
  children,
  busy = false,
  isOver = false,
  homeLink = true,
}: {
  children: ReactNode;
  /** True while waiting for something; sets aria-busy on <main>. */
  busy?: boolean;
  /** True when something ended or failed. */
  isOver?: boolean;
  /** Link the lockup to home. Pass false where leaving would interrupt a game. */
  homeLink?: boolean;
}) {
  return (
    <div className="notice-page">
      <header className="topbar">
        <Lockup href={homeLink ? "/" : undefined} />
      </header>
      <main id="main-content" className="notice" aria-busy={busy || undefined}>
        {children}
      </main>
      <div
        className={`notice-seats ${busy ? "notice-seats--busy" : isOver ? "notice-seats--over" : ""}`}
        aria-hidden="true"
      >
        {[1, 2, 3, 4, 5, 6].map((seat) => (
          <span key={seat} data-seat={seat} />
        ))}
      </div>
    </div>
  );
}

export function LoadingNotice({ label = "Loading" }: { label?: string }) {
  return (
    <NoticeShell busy>
      <h1>
        {label}
        <span className="loading-dots" />
      </h1>
    </NoticeShell>
  );
}

export function ErrorNotice({
  title,
  body,
  onRetry,
}: {
  title: string;
  body: string;
  onRetry?: () => void;
}) {
  return (
    <NoticeShell isOver>
      <h1>{title}</h1>
      <p className="muted">{body}</p>
      <div className="row">
        {onRetry ? (
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            Try again
          </button>
        ) : null}
        <Link className={`btn ${onRetry ? "btn--quiet" : "btn--primary"}`} href="/">
          Go home
        </Link>
      </div>
    </NoticeShell>
  );
}

/** "Sign in with HAM" page that brings you back to `returnTo` afterwards. */
export function SignInNotice({
  returnTo,
  authMode,
  title,
  body,
}: {
  returnTo: string;
  authMode: AuthMode;
  title: string;
  body: string;
}) {
  const authError = useAuthErrorMessage();
  return (
    <NoticeShell>
      <h1>{title}</h1>
      <p className="muted">{body}</p>
      {authError ? (
        <p className="field__error" role="alert">
          {authError}
        </p>
      ) : null}
      <a className="btn btn--primary btn--big" href={loginUrl(returnTo)}>
        Sign in with HAM
      </a>
      {authMode === "fixture" ? <FixtureTag /> : null}
    </NoticeShell>
  );
}
