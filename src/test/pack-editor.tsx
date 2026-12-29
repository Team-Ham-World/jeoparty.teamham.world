/** What the pack editor's tests share: the editor on screen, and hands to work it with. */
import { act, fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";
import type { QuestionPack } from "@/features/content";
import { PackEditor, type PackEditorProps } from "@/features/editor/pack-editor";
import { ToastProvider } from "@/features/ui/toasts";
import { writtenPack } from "./packs";

/** The editor with a stored, finished pack, unless the test says otherwise. */
export function editor(props: Partial<PackEditorProps> = {}) {
  return (
    <ToastProvider>
      <PackEditor
        initial={writtenPack()}
        storedId="p1"
        onSave={async () => "p1"}
        onHost={async () => {}}
        onUploadPicture={async () => {
          throw new Error("This test uploads nothing.");
        }}
        onNavigate={() => {}}
        {...props}
      />
    </ToastProvider>
  );
}

export const saveMock = () =>
  vi.fn<(pack: QuestionPack, newTitle?: string) => Promise<string>>(async () => "p1");

// `hidden` skips a check of what is out of sight, which is slow with this many cells on the board.
export const field = (name: string) => screen.getByRole("textbox", { name, hidden: true });
export const button = (name: string | RegExp) => screen.getByRole("button", { name, hidden: true });
export const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
export const press = (key: string, options = {}) =>
  fireEvent.keyDown(document.activeElement!, { key, ...options });
export const click = (name: string | RegExp) => act(async () => fireEvent.click(button(name)));

/** The editor's save-state live region (the toast region is a status too). */
export function saveStatus() {
  const region = screen.getAllByRole("status").find((el) => el.closest(".ed-bar"));
  if (!region) throw new Error("No save status in the editor bar");
  return region;
}
