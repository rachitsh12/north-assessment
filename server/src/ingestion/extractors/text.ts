import type { ExtractionResult } from '../../types.js';

export async function extractText(buffer: Buffer): Promise<ExtractionResult> {
  // Strip a UTF-8 BOM if present. Validation has already confirmed valid UTF-8.
  const text = buffer.toString('utf8').replace(/^﻿/, '');
  return { text, pageCount: null, notes: [] };
}
