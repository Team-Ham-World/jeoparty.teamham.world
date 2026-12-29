"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { HostView } from "@/features/engine/contract";
import type { RoomConnection } from "@/features/network/connection";
import type { DisplayLinkResponse } from "@/features/network/protocol";
import { CopyField } from "@/features/ui/copy-field";
import { Icon } from "@/features/ui/icons";
import { QrCode } from "@/features/ui/qr-code";

/** The newest big screen link made during this visit, and how making it is going. */
export interface TvLink {
  /** Null when there is none, or when a newer one from another tab has ended it. */
  url: string | null;
  /** Not twice at a time. And not while the page is out of touch: a screen could be on by now. */
  canMake: boolean;
  error: string | null;
  /** Asks the server for a new link; null if that failed. Screens on the old link drop off. */
  make: () => Promise<string | null>;
}

/**
 * The lobby and the dialog during a game both use the link, so the page keeps
 * it here once: only one can be in the making, and both show the same one. In
 * memory only: the link is a key, so it never goes in browser storage.
 */
export function useTvLink(
  /** Hears of the room's newest link, wherever that was made. */
  connection: Pick<RoomConnection<HostView>, "displayLinkNumber" | "stale">,
  create: () => Promise<DisplayLinkResponse>,
): TvLink {
  const newest = connection.displayLinkNumber;
  const [link, setLink] = useState<DisplayLinkResponse | null>(null);
  const [isMaking, setIsMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(newest);
  useEffect(() => {
    latest.current = newest;
  }, [newest]);

  async function make() {
    setIsMaking(true);
    setError(null);
    try {
      const made = await create();
      // Right away, which also brings `latest` up to date with what the page has just heard.
      flushSync(() => setLink(made));
      if (made.linkNumber >= latest.current) return made.url;
      setError("A newer link was made in another tab.");
      return null;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t make a link. Try again.");
      return null;
    } finally {
      setIsMaking(false);
    }
  }

  // Our own can be newer than what we have heard of so far, but never older. And while a new one is
  // being made, it is about to stop working.
  const url = link && !isMaking && link.linkNumber >= newest ? link.url : null;
  return { url, canMake: !isMaking && !connection.stale, error, make };
}

/** Whether the big screen is on, in words. Empty while it isn't: the buttons say what to do. */
export function BigScreenStatus({ connected }: { connected: number }) {
  return (
    <span role="status">
      {connected > 0 ? (
        <span className="tag">
          <Icon name="check" /> {connected === 1 ? "Connected" : `${connected} connected`}
        </span>
      ) : null}
    </span>
  );
}

type Place = "here" | "elsewhere";

/**
 * Puts the game on the big screen: in a new window here, for a TV or projector
 * on this computer, or with a link for another device. A new link cuts off the
 * screens on the old one, so with one connected it asks first.
 */
export function BigScreen({ link, connected }: { link: TvLink; connected: number }) {
  const [isLinkShown, setIsLinkShown] = useState(false);
  const [askingFor, setAskingFor] = useState<Place | null>(null);
  const askedBy = useRef<HTMLButtonElement>(null);
  const shownUrl = isLinkShown ? link.url : null;

  async function open(place: Place, known: string | null) {
    setAskingFor(null);
    // Opened right at the click: a browser blocks windows that open on their own later.
    const tab = place === "here" ? window.open("", "_blank") : null;
    const url = known ?? (await link.make());
    if (tab && url) {
      tab.opener = null;
      tab.location.replace(url);
      return;
    }
    tab?.close();
    // Also the way out when the browser blocked the window. A link from before still works.
    setIsLinkShown((url ?? link.url) !== null);
  }

  /** With a link from earlier in this visit nothing has to be replaced. */
  function openWithLink(place: Place, trigger: HTMLButtonElement) {
    askedBy.current = trigger;
    if (link.url || connected === 0) void open(place, link.url);
    else setAskingFor(place);
  }

  function replaceLink(trigger: HTMLButtonElement) {
    askedBy.current = trigger;
    if (connected === 0) void open("elsewhere", null);
    else setAskingFor("elsewhere");
  }

  return (
    <div className="stack">
      {shownUrl ? (
        <div className="host-display-link">
          <QrCode
            value={shownUrl}
            label="QR code for the big screen link"
            className="host-display-link__qr"
          />
          <div className="stack stack--tight">
            <CopyField value={shownUrl} label="Big screen link" />
            <div className="row">
              <a className="btn btn--small" href={shownUrl} target="_blank" rel="noopener">
                Open on this device
              </a>
              <LinkButton link={link} className="btn btn--small" onPress={replaceLink}>
                Replace link
              </LinkButton>
            </div>
          </div>
        </div>
      ) : (
        <div className="host-display-choices">
          <LinkButton link={link} onPress={(button) => openWithLink("here", button)}>
            Open on this device
          </LinkButton>
          <LinkButton link={link} onPress={(button) => openWithLink("elsewhere", button)}>
            Open on another device
          </LinkButton>
        </div>
      )}
      {askingFor ? (
        <div className="stack stack--tight">
          <p role="alert">
            <strong>Make a new link?</strong> The screen that’s connected now goes dark.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn"
              autoFocus
              onClick={() => {
                setAskingFor(null);
                askedBy.current?.focus();
              }}
            >
              Cancel
            </button>
            <LinkButton
              link={link}
              className="btn btn--bad"
              onPress={() => void open(askingFor, null)}
            >
              Make a new link
            </LinkButton>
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

/**
 * Off while no link can be made, but not `disabled`: that would take the focus from it, and the page
 * is out of touch for a moment each time the host comes back to it.
 */
function LinkButton({
  link,
  className = "btn",
  onPress,
  children,
}: {
  link: TvLink;
  className?: string;
  onPress: (button: HTMLButtonElement) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-disabled={!link.canMake || undefined}
      onClick={link.canMake ? (event) => onPress(event.currentTarget) : undefined}
    >
      {children}
    </button>
  );
}
