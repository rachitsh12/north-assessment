import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import type { IncomingFile, SupportedFormat, ValidatedFile } from '../types.js';

export type ValidationOutcome =
  | { ok: true; file: ValidatedFile }
  | { ok: false; safeName: string; reason: string };

/** Extension allow-list. Anything else is rejected before any parsing happens. */
const EXTENSION_FORMATS: Record<string, SupportedFormat> = {
  '.pdf': 'pdf',
  '.txt': 'text',
  '.md': 'text',
  '.csv': 'csv',
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXTENSION_FORMATS);

/**
 * Produces a display-safe filename: strips any path components, control
 * characters and characters that are unsafe in HTML/filesystems, and caps the
 * length. Files are never written to disk, but the name is stored and rendered.
 */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim();
  const capped = cleaned.length > 120 ? cleaned.slice(0, 100) + '…' + cleaned.slice(-19) : cleaned;
  return capped || 'unnamed';
}

function looksLikePdf(buf: Buffer): boolean {
  // PDF header may be preceded by a little junk; the spec allows it within the first 1024 bytes.
  return buf.subarray(0, 1024).includes('%PDF-');
}

/**
 * Text-based formats must be valid UTF-8 with no NUL bytes. This stops binaries
 * (executables, images, zips) renamed to .txt/.csv from reaching the parsers.
 */
function looksLikeText(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

export function validateFile(file: IncomingFile, maxSizeBytes: number): ValidationOutcome {
  const safeName = sanitizeFilename(file.originalName);
  const ext = extname(safeName).toLowerCase();
  const format = EXTENSION_FORMATS[ext];

  if (!format) {
    return {
      ok: false,
      safeName,
      reason: `Unsupported file type "${ext || 'none'}". Accepted: ${ACCEPTED_EXTENSIONS.join(', ')}`,
    };
  }
  if (file.buffer.length === 0) return { ok: false, safeName, reason: 'File is empty.' };
  if (file.buffer.length > maxSizeBytes) {
    return { ok: false, safeName, reason: `File exceeds the ${Math.round(maxSizeBytes / 1024 / 1024)} MB limit.` };
  }

  // Content sniffing: the declared extension must match the actual bytes.
  if (format === 'pdf' && !looksLikePdf(file.buffer)) {
    return { ok: false, safeName, reason: 'File has a .pdf extension but is not a valid PDF.' };
  }
  if ((format === 'text' || format === 'csv') && !looksLikeText(file.buffer)) {
    return { ok: false, safeName, reason: `File has a ${ext} extension but contains binary (non UTF-8) content.` };
  }

  return {
    ok: true,
    file: {
      safeName,
      format,
      mimeType: file.mimeType,
      sizeBytes: file.buffer.length,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      buffer: file.buffer,
    },
  };
}
