/*
  The icon set: one 24-unit grid, one heavy round stroke, drawn to sit beside
  bold Georama. Icons are always decoration next to a word or an aria-label.
*/

/** These have too many parts for the heavy stroke. */
const FINE = new Set<string>(["picture", "speaker", "muted"]);

const PATHS = {
  check: "M4.5 12.8 10 18.2 19.8 6.4",
  cross: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  plusMinus: "M12 3.6v10.2M6.9 8.7h10.2M6.9 20h10.2",
  up: "M12 19V5.5M5.8 11.6 12 5.4l6.2 6.2",
  down: "M12 5v13.5M5.8 12.4 12 18.6l6.2-6.2",
  back: "M19 12H5.5M11.6 5.8 5.4 12l6.2 6.2",
  next: "M5 12h13.5M12.4 5.8 18.6 12l-6.2 6.2",
  more: "M5.5 9 12 15.5 18.5 9",
  picture: "M3.5 5h17v14h-17ZM4 17l5-5.5 4 4 2.5-2.5 5 5M15.8 8.9v.2",
  speaker: "M3 9h3l5.5-4.5v15L6 15H3ZM16 9a5 5 0 0 1 0 6M19.5 5.5a10 10 0 0 1 0 13",
  muted: "M3 9h3l5.5-4.5v15L6 15H3ZM16.5 9.5l5 5m0-5-5 5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg className={`icon ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={PATHS[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth={FINE.has(name) ? 2.5 : 3.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
