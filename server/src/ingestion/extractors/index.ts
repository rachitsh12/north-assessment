import type { ExtractionResult, SupportedFormat } from '../../types.js';
import { ExtractionError } from '../../errors.js';
import { extractPdf } from './pdf.js';
import { extractText } from './text.js';
import { extractCsv } from './csv.js';

export type Extractor = (buffer: Buffer) => Promise<ExtractionResult>;

/**
 * Format -> extractor registry. Adding a format (e.g. DOCX, OCR for images) means
 * adding one extractor and one entry here plus the extension in validate.ts.
 */
const registry: Record<SupportedFormat, Extractor> = {
  pdf: extractPdf,
  text: extractText,
  csv: extractCsv,
};

/** Minimum amount of non-whitespace text for a document to be considered readable. */
const MIN_MEANINGFUL_CHARS = 20;

export async function extractContent(format: SupportedFormat, buffer: Buffer): Promise<ExtractionResult> {
  const result = await registry[format](buffer);
  const text = normaliseWhitespace(result.text);
  if (text.replace(/\s/g, '').length < MIN_MEANINGFUL_CHARS) {
    throw new ExtractionError(
      format === 'pdf'
        ? 'No extractable text found. The PDF may be scanned/image-only (OCR is not enabled) or empty.'
        : 'Document contains no meaningful text.',
    );
  }
  return { ...result, text };
}

export function normaliseWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
