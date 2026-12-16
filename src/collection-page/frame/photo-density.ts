type DensityTier = { key: string; zoom: number; cols: number };

// The atlas supplies levels in descending zoom order and only caches a full
// tier after validating the decoded dimensions against its signed projection.
// Compare true raster pixels per CSS pixel, not the cover's projected width;
// a return thumbnail may inherit a much larger tier's placement metadata.
export function sharperDecodedTier<T extends DensityTier>(
  levels: readonly T[],
  decodedOnly: (key: string) => unknown,
  current?: { level: T; naturalWidth: number },
) {
  const currentDensity = current ? (current.level.zoom * current.naturalWidth) / current.level.cols : 0;
  for (const level of levels) {
    if (level.zoom <= currentDensity) return;
    if (decodedOnly(level.key)) return level;
  }
}
