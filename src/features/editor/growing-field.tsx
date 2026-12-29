import type { KeyboardEvent, TextareaHTMLAttributes } from "react";

/**
 * A text field that is as tall as its text, so nothing typed in it is ever
 * hidden. The copy of the text beside it (`data-text`, see `.ed-grow` in
 * editor.css) sets the height. Enter runs `onDone`; Shift+Enter starts a new
 * line where that makes sense.
 */
export function GrowingField({
  value,
  onValue,
  onDone,
  oneLine = false,
  className = "",
  ...field
}: {
  value: string;
  onValue: (value: string) => void;
  /** The author pressed Enter: on to the next thing. */
  onDone: () => void;
  /** Titles: a line break becomes a space. */
  oneLine?: boolean;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onKeyDown">) {
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.shiftKey && !oneLine) return;
    event.preventDefault();
    onDone();
  }
  return (
    <span className={`ed-grow ${className}`} data-text={value || field.placeholder}>
      <textarea
        rows={1}
        enterKeyHint="next"
        {...field}
        value={value}
        onChange={({ target }) =>
          onValue(oneLine ? target.value.replace(/\s*\n\s*/g, " ") : target.value)
        }
        onKeyDown={onKeyDown}
      />
    </span>
  );
}
