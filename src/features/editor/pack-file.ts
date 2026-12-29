/** Packs as JSON files: importing, exporting, and saying what is wrong with one. */
import {
  parsePackDraftJson,
  pictureRefs,
  replacePictures,
  type QuestionPack,
  type ValidationError,
} from "@/features/content";
import { plural } from "@/features/ui/format";
import { describeSpot, openPack, packForSave, spotAt } from "./pack-draft";

/**
 * Reads a pack, finished or not, or says in a sentence what is wrong with the file. Rows and
 * categories with nothing in them are left out, as when the editor saves: then the pack list
 * misses the same things in it as the editor.
 */
export async function readPackFile(
  file: File,
): Promise<{ pack: QuestionPack } | { problem: string }> {
  const result = parsePackDraftJson(await file.text());
  if (result.ok) return { pack: packForSave(openPack(result.data)) };
  return { problem: `Couldn’t import ${file.name}. ${whatIsWrong(result.errors)}` };
}

function whatIsWrong(errors: readonly ValidationError[]): string {
  if (errors.some(({ path }) => path === "$" || path === "schemaVersion"))
    return "It isn’t a question pack.";
  const [first, ...more] = errors;
  const rest = more.length > 0 ? ` (and ${plural(more.length, "more problem")})` : "";
  return `${describePath(first)}: ${friendlyMessage(first.message)}${rest}`;
}

/**
 * The same pack without the pictures that `errors` are about, and the clues
 * that lose theirs. A file only says which pictures a pack uses, and the server
 * may not have all of them.
 */
export function withoutPictures(
  pack: QuestionPack,
  errors: readonly ValidationError[],
): { pack: QuestionPack; clues: string[] } {
  const refused = new Set(errors.map(({ path }) => path));
  const missing = pictureRefs(pack).filter(({ path }) => refused.has(path));
  const ids = new Set(missing.map(({ id }) => id));
  const sheet = openPack(pack);
  const rest = replacePictures(pack, (id) => (ids.has(id) ? null : id));
  return {
    pack: packForSave(openPack(rest)), // A clue that was only a picture is empty now.
    clues: missing.map(({ path }) => describeSpot(spotAt(path, pack, sheet), sheet)),
  };
}

export function downloadPack(pack: QuestionPack): void {
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportFileName(pack.title);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Download name for a pack. Titles with no a-z or 0-9 leave nothing to slug, so they get a default. */
export function exportFileName(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "ham-quiz-pack"}.json`;
}

/**
 * The shared validator speaks in schema terms ("Expected a non-empty
 * string."). Translate the common ones into what a pack author would say;
 * anything else passes through unchanged.
 */
export function friendlyMessage(message: string): string {
  if (message === "Expected a non-empty string.") return "Can’t be empty.";
  if (message === "Expected a positive safe integer.") return "Use a whole number above 0.";
  const clues = /^Expected (\d+) clues from dimensions\.cluesPerCategory, but found (\d+)\.$/.exec(
    message,
  );
  if (clues)
    return `Every category needs the same number of clues as the first one (${clues[1]}); this one has ${clues[2]}.`;
  return message;
}

/** Plain words for a place in a file that can't be imported. */
function describePath({ path }: ValidationError): string {
  if (path === "title") return "Pack title";
  if (path === "description") return "Description";
  const category = /^categories\[(\d+)\]\.?(.*)$/.exec(path);
  if (category) {
    const name = `Category ${Number(category[1]) + 1}`;
    const clue = /^(?:clues\[(\d+)\]|finalClue)\.?(.*)$/.exec(category[2]);
    if (!clue) return category[2] ? `${name}, ${category[2]}` : name;
    const which = clue[1] === undefined ? "final clue" : `clue ${Number(clue[1]) + 1}`;
    return clue[2] ? `${name}, ${which}, ${clue[2]}` : `${name}, ${which}`;
  }
  const round = /^scoring\.rounds\[(\d+)\]/.exec(path);
  if (round) return `Round ${Number(round[1]) + 1} points`;
  if (path.startsWith("dimensions")) return "Board size";
  return path;
}
