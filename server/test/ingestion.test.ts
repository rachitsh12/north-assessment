import { describe, expect, it } from 'vitest';
import { sanitizeFilename, validateFile } from '../src/ingestion/validate.js';
import { extractContent } from '../src/ingestion/extractors/index.js';
import { chunkText } from '../src/ingestion/chunk.js';
import { buildPdf } from '../scripts/pdf-writer.js';

const MB = 1024 * 1024;
const file = (originalName: string, content: string | Buffer, mimeType = 'application/octet-stream') => ({
  originalName,
  mimeType,
  buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'),
});

describe('validateFile', () => {
  it('accepts supported text, csv and pdf files', () => {
    expect(validateFile(file('a.txt', 'hello world'), MB).ok).toBe(true);
    expect(validateFile(file('a.csv', 'x,y\n1,2'), MB).ok).toBe(true);
    expect(validateFile(file('a.pdf', buildPdf(['Hello'])), MB).ok).toBe(true);
  });

  it('rejects unsupported extensions', () => {
    const r = validateFile(file('payload.exe', 'MZ...'), MB);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.reason).toMatch(/Unsupported file type/);
  });

  it('rejects files whose content does not match the extension', () => {
    const fakePdf = validateFile(file('invoice.pdf', 'this is not a pdf'), MB);
    expect(fakePdf.ok).toBe(false);
    const binaryTxt = validateFile(file('notes.txt', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01])), MB);
    expect(binaryTxt.ok).toBe(false);
  });

  it('rejects empty and oversized files', () => {
    expect(validateFile(file('a.txt', ''), MB).ok).toBe(false);
    expect(validateFile(file('a.txt', 'x'.repeat(2048)), 1024).ok).toBe(false);
  });

  it('sanitises path traversal and markup out of filenames', () => {
    expect(sanitizeFilename('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(sanitizeFilename('C:\\Users\\x\\<script>.txt')).toBe('script.txt');
    expect(sanitizeFilename('...')).toBe('unnamed');
  });
});

describe('extractContent', () => {
  it('extracts text from a PDF with page markers', async () => {
    const pdf = buildPdf(['Applicant Name: Jane Example', 'Annual Revenue: GBP 1,250,000']);
    const result = await extractContent('pdf', pdf);
    expect(result.pageCount).toBe(1);
    expect(result.text).toContain('[Page 1]');
    expect(result.text).toContain('Applicant Name: Jane Example');
  });

  it('renders CSV rows with their column names', async () => {
    const result = await extractContent('csv', Buffer.from('Name,Revenue\nAcme Ltd,100000\nBeta plc,250000\n'));
    expect(result.text).toContain('Row 1: Name=Acme Ltd; Revenue=100000');
    expect(result.notes[0]).toMatch(/2 rows x 2 columns/);
  });

  it('fails gracefully on a corrupt PDF', async () => {
    const corrupt = Buffer.from('%PDF-1.4\n%garbage that is not a pdf body');
    await expect(extractContent('pdf', corrupt)).rejects.toThrow(/corrupt|malformed|Could not read/i);
  });

  it('rejects documents with no meaningful text', async () => {
    await expect(extractContent('text', Buffer.from('   \n\n  '))).rejects.toThrow(/no meaningful text/);
  });
});

describe('chunkText', () => {
  it('returns a single chunk for short text', () => {
    expect(chunkText('short', 100, 3)).toEqual({ chunks: ['short'], truncated: false });
  });

  it('splits on paragraph boundaries and reports truncation', () => {
    const para = 'a'.repeat(60);
    const text = Array.from({ length: 10 }, () => para).join('\n\n');
    const plan = chunkText(text, 130, 2);
    expect(plan.chunks).toHaveLength(2);
    expect(plan.chunks.every((c) => c.length <= 130)).toBe(true);
    expect(plan.truncated).toBe(true);
  });
});
