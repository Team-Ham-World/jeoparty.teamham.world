"use client";

import { useState, type ComponentProps } from "react";
import { ROOM_CODE_ALPHABET } from "@/features/network/protocol";

const BLOCKS = [0, 1, 2, 3, 4];

/** Keep only room-code letters, uppercased: "bc d-fg" → "BCDFG". */
export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .split("")
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join("")
    .slice(0, BLOCKS.length);
}

/**
 * The room code, with a white block for each letter. It is one ordinary text
 * field lying over five blocks: the blocks show the letters, and the field's
 * own text is see-through. That text is spaced one block apart (home.css), so
 * the cursor, pasting and selecting work the way they always do.
 */
export function CodeField({
  value,
  onChange,
  ...input
}: {
  value: string;
  onChange: (code: string) => void;
} & Omit<ComponentProps<"input">, "value" | "onChange" | "className">) {
  /** How many letters are before the cursor: the next one goes into that block. */
  const [cursor, setCursor] = useState(0);
  const next = Math.min(cursor, BLOCKS.length - 1);
  return (
    <div className="code-field">
      <input
        {...input}
        className="code-field__input"
        value={value}
        onSelect={(event) => setCursor(event.currentTarget.selectionStart ?? 0)}
        onChange={(event) => {
          const field = event.currentTarget;
          const typed = field.value;
          const before = normalizeRoomCode(typed.slice(0, field.selectionStart ?? typed.length));
          const code = normalizeRoomCode(typed);
          // A browser moves the cursor to the end when the text is replaced, so it is put back.
          field.value = code;
          field.setSelectionRange(before.length, before.length);
          setCursor(before.length);
          onChange(code);
        }}
      />
      <div className="code-field__blocks" aria-hidden="true">
        {BLOCKS.map((block) => (
          <span key={block} className={block === next ? "is-next" : undefined}>
            {value[block]}
          </span>
        ))}
      </div>
    </div>
  );
}
