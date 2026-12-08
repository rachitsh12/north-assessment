export interface ChunkPlan {
  chunks: string[];
  /** True if content beyond maxChunks * maxChars was dropped. */
  truncated: boolean;
}

/**
 * Splits a long document into chunks of at most `maxChars`, preferring
 * paragraph, then line, then hard boundaries. Each chunk is analysed separately
 * (still within the same document boundary) and the facts are merged. Anything
 * beyond `maxChunks` is dropped and reported as truncated, never silently.
 */
export function chunkText(text: string, maxChars: number, maxChunks: number): ChunkPlan {
  if (text.length <= maxChars) return { chunks: [text], truncated: false };

  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 0 && chunks.length < maxChunks) {
    if (rest.length <= maxChars) {
      chunks.push(rest);
      rest = '';
      break;
    }
    const window = rest.slice(0, maxChars);
    let cut = window.lastIndexOf('\n\n');
    if (cut < maxChars * 0.5) cut = window.lastIndexOf('\n');
    if (cut < maxChars * 0.5) cut = maxChars;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  return { chunks, truncated: rest.length > 0 };
}
