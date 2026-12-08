import Papa from 'papaparse';
import type { ExtractionResult } from '../../types.js';
import { ExtractionError } from '../../errors.js';

/**
 * CSV is rendered as "Row N: header=value; header=value" lines. This keeps each
 * value next to its column name, so the model can quote a row verbatim and the
 * server can verify the quote against this text.
 */
export async function extractCsv(buffer: Buffer): Promise<ExtractionResult> {
  const raw = buffer.toString('utf8').replace(/^﻿/, '');
  const parsed = Papa.parse<Record<string, string>>(raw, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });

  const headers = (parsed.meta.fields ?? []).filter(Boolean);
  if (headers.length === 0 || parsed.data.length === 0) {
    throw new ExtractionError('CSV has no header row or no data rows.');
  }

  const lines = parsed.data.map((row, i) => {
    const cells = headers.map((h) => `${h}=${(row[h] ?? '').trim()}`);
    return `Row ${i + 1}: ${cells.join('; ')}`;
  });

  const notes = [`CSV: ${parsed.data.length} rows x ${headers.length} columns (${headers.join(', ')})`];
  if (parsed.errors.length > 0) {
    notes.push(`${parsed.errors.length} malformed row(s) were parsed on a best-effort basis.`);
  }
  return { text: `Columns: ${headers.join(', ')}\n${lines.join('\n')}`, pageCount: null, notes };
}
