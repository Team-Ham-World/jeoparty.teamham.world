import { clueCount } from "@/features/content";
import type { PackSummary } from "@/features/network/protocol";
import { plural } from "./format";

const GROUPS = [
  { source: "mine", label: "My packs" },
  { source: "builtIn", label: "Built in" },
] as const;

/**
 * Packs as the options of a <select>. An unfinished one can't be played, so it
 * is off, with what it still needs next to it.
 */
export function PackOptions({ packs }: { packs: readonly PackSummary[] }) {
  return GROUPS.map(({ source, label }) => {
    const group = packs.filter((pack) => pack.source === source);
    if (group.length === 0) return null;
    return (
      <optgroup key={source} label={label}>
        {group.map(({ id, title, rounds, toGo }) => (
          <option key={id} value={id} disabled={toGo > 0}>
            {title.trim() || "Untitled pack"} ·{" "}
            {toGo > 0 ? `${toGo} to go` : plural(clueCount(rounds), "clue")}
          </option>
        ))}
      </optgroup>
    );
  });
}
