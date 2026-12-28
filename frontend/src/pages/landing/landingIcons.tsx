/** The landing's line icons (24 × 24 paths, stroked in the current colour). */
const PATHS = {
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20",
  down: "m5 9 7 7 7-7",
  menu: "M3 6h18M3 12h18M3 18h18",
  phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 17h2",
  cube: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5",
  play: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8.4v7.2l6-3.6z",
  check: "M4 12l5 5L20 6",
  roll: "M5 3h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M19 6h2a1 1 0 0 1 1 1v5l-10 2v2m-2 0h4v6h-4z",
  layers: "M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  expand: "M9 4H4v5M15 4h5v5M4 15v5h5M15 20h5v-5",
  rotate: "M8 16c-4-1-6-2.5-6-4.5 0-2.8 4-5 10-5s10 2.2 10 5c0 2.4-3.5 4.7-9 5M16 13l-3.5 3.5L16 20",
  scan: "M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 9l5-2.7L17 9v6l-5 2.7L7 15zM7 9l5 3 5-3m-5 3v5",
  calc: "M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14v4M8 18h.01M12 18h.01",
  download: "M12 2v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  compare: "m8 7-5 5 5 5m8-10 5 5-5 5",
  repeat: "M3 5v6h6M3 11a9 9 0 1 1 2 7",
  close: "M6 6l12 12M18 6 6 18",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <i>
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d={PATHS[name]} />
      </svg>
    </i>
  );
}
