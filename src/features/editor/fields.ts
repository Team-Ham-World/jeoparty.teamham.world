/** Getting the cursor into the editor's text fields, and keys that are pressed there. */
import type { KeyboardEvent, MouseEvent } from "react";

/** Puts the cursor in a field, behind what is already written there. */
export function focusEnd(id: string): void {
  const field = document.getElementById(id);
  field?.focus();
  if (field instanceof HTMLTextAreaElement)
    field.setSelectionRange(field.value.length, field.value.length);
}

/** For the box around a field: pressing it beside the words goes into the field as well. */
export function goInto(event: MouseEvent<HTMLElement>, fieldId: string): void {
  if (!(event.target instanceof Element) || event.target.closest("button, input, textarea, label"))
    return;
  event.preventDefault(); // Or the cursor would leave the field again.
  if (document.activeElement?.id !== fieldId) focusEnd(fieldId);
}

/** The text field that has the cursor. */
export const currentField = () => document.activeElement?.closest("input, textarea") ?? null;

/**
 * Whether a key belongs to a character that takes more than one, as in Japanese. Then Enter and
 * Escape are about that character. Safari only says so with the old key code.
 */
export const isComposing = ({ nativeEvent }: KeyboardEvent) =>
  nativeEvent.isComposing || nativeEvent.keyCode === 229;

/** There, putting the cursor in a field brings up the keyboard, which covers half of the screen. */
export const isTouchScreen = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;
