export type EditionCover = { headline: string; alt: string };

export function isEditionCover(value: unknown): value is EditionCover {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { headline, alt } = value as Record<string, unknown>;
  return Object.keys(value).length === 2
    && typeof headline === "string" && headline.trim().length > 0 && headline.length <= 100
    && typeof alt === "string" && alt.trim().length > 0 && alt.length <= 240;
}

// An issue's printed date is the start of its UTC window, one day before the archive URL.
export function editionArtworkPath(windowStart: string) {
  const day = windowStart.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Invalid illustration date.");
  return `/press/lead-${day}.png`;
}
