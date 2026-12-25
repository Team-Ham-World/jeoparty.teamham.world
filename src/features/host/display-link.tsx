"use client";

import { useRef, useState } from "react";
import { CopyField } from "@/features/ui/copy-field";
import { QrCode } from "@/features/ui/qr-code";

/** The newest TV link made during this visit, and how making it is going. */
export interface TvLink {
  url: string | null;
  isMaking: boolean;
  error: string | null;
  /** Asks the server for a new link. Screens on the old one drop off. */
  make: () => void;
}

/**
 * The lobby and the "TV link" dialog both show the link, so the page keeps it
 * here once: only one can be in the making, and both show the same one. In
 * memory only: the link is a key, so it never goes in browser storage.
 */
export function useTvLink(create: () => Promise<string>): TvLink {
  const [url, setUrl] = useState<string | null>(null);
  const [isMaking, setIsMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function make() {
    setIsMaking(true);
    setError(null);
    try {
      setUrl(await create());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t make a display link.");
    }
    setIsMaking(false);
  }

  return { url, isMaking, error, make: () => void make() };
}

/**
 * Shows the TV link, or a button to make one. `confirmFirst` asks for a second
 * click before replacing a link, for when a game is on the TV.
 */
export function DisplayLinkPanel({
  link,
  confirmFirst = false,
}: {
  link: TvLink;
  confirmFirst?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Hidden while a new link is being made: the old one is about to stop working.
  const url = link.isMaking ? null : link.url;

  function make() {
    setConfirming(false);
    link.make();
  }

  function request() {
    if (confirmFirst) setConfirming(true);
    else make();
  }

  function cancel() {
    setConfirming(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="stack">
      {url ? (
        <div className="host-display-link">
          <QrCode
            value={url}
            label="QR code for the display link"
            className="host-display-link__qr"
          />
          <div className="stack stack--tight">
            <CopyField value={url} label="Display link" />
            <div className="row">
              <a className="btn btn--small" href={url} target="_blank" rel="noopener">
                Open on this device
              </a>
              <button
                ref={triggerRef}
                type="button"
                className="btn btn--quiet btn--small"
                onClick={request}
              >
                Make a new link
              </button>
            </div>
            <p className="field__hint">Making a new link disconnects screens using the old one.</p>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">
            Shows the board on a TV or projector. It works without signing in, so only open it
            there.
          </p>
          <p className="field__hint">
            Already on a screen? A new link disconnects any screen using the old one.
          </p>
          <div className="row">
            <button
              ref={triggerRef}
              type="button"
              className="btn btn--primary"
              onClick={request}
              aria-busy={link.isMaking || undefined}
              disabled={link.isMaking}
            >
              {link.isMaking ? "Making link…" : "Get display link"}
            </button>
          </div>
        </>
      )}
      {confirming ? (
        <div className="stack stack--tight">
          <p role="alert">
            <strong>Replace the TV link now?</strong> A screen showing the game drops off until you
            open the new link on it.
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={cancel} autoFocus>
              Cancel
            </button>
            <button type="button" className="btn btn--bad" onClick={make}>
              Yes, make a new link
            </button>
          </div>
        </div>
      ) : null}
      {link.error ? (
        <p className="field__error" role="alert">
          {link.error}
        </p>
      ) : null}
    </div>
  );
}
