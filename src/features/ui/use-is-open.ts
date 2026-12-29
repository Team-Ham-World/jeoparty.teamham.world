"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Whether the page is still open. Nothing holds up the browser's Back, so what was asked for here
 * can be answered after it, and then it mustn't open another page.
 */
export function useIsOpen(): RefObject<boolean> {
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  return isOpen;
}
