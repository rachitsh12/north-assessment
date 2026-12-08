import { PDFParse } from 'pdf-parse';
import type { ExtractionResult } from '../../types.js';
import { ExtractionError, errorMessage } from '../../errors.js';

/** Upper bound on pages parsed, to protect the server from pathological PDFs. */
const MAX_PAGES = 200;

export async function extractPdf(buffer: Buffer): Promise<ExtractionResult> {
  // pdf.js may transfer/detach the buffer it receives, so give it a copy.
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText({ first: MAX_PAGES });
    // Mark page boundaries so the model can cite page numbers in quotes/notes.
    const text = result.pages.map((p) => `[Page ${p.num}]\n${p.text}`).join('\n\n');
    const notes = result.total > MAX_PAGES ? [`Only the first ${MAX_PAGES} of ${result.total} pages were read.`] : [];
    return { text, pageCount: result.total, notes };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'PasswordException') throw new ExtractionError('PDF is password-protected.');
    if (name === 'InvalidPDFException') throw new ExtractionError('PDF is corrupt or malformed.');
    throw new ExtractionError(`Could not read PDF: ${errorMessage(err)}`);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}
