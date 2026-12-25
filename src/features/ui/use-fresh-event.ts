"use client";

import { useState } from "react";
import type { GameEvent, ViewCommon } from "@/features/engine/contract";

/**
 * The view's `lastEvent`, but only if it happened while this screen was
 * watching. The first view, and the first one after a lost connection
 * (`stale`), may bring an event from a while ago: that one is old news, so it
 * never plays an effect.
 */
export function useFreshEvent(
  view: ViewCommon | null,
  stale: boolean,
): { revision: number; event: GameEvent } | null {
  const [watching, setWatching] = useState(false);
  /** The newest event that is old news; until we watch, all of them are. */
  const [oldNews, setOldNews] = useState(Infinity);
  // Adjusting state during render is React's pattern for "remember what it was when this changed".
  if (view && watching === stale) {
    setWatching(!stale);
    if (!stale) {
      setOldNews(view.lastEvent?.revision ?? view.revision);
      return null;
    }
  }
  const last = view?.lastEvent ?? null;
  return last && last.revision > oldNews ? last : null;
}
