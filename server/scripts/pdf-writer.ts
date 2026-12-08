/**
 * Minimal, dependency-free PDF writer used to generate synthetic sample documents
 * and test fixtures. Supports plain text lines in Helvetica across multiple pages.
 */
const LINES_PER_PAGE = 48;

function escapePdfText(s: string): string {
  // Restrict to printable ASCII so the standard font encoding renders it.
  return s.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
}

export function buildPdf(lines: string[], title = 'Document'): Buffer {
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(lines.length, 1); i += LINES_PER_PAGE) pages.push(lines.slice(i, i + LINES_PER_PAGE));

  // Object numbering: 1 catalog, 2 pages tree, 3 font, 4 info, then (page, content) pairs.
  const objects: string[] = [];
  const pageObjNums = pages.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = `<< /Title (${escapePdfText(title)}) /Producer (workbench-sample-generator) >>`;

  pages.forEach((pageLines, i) => {
    const pageNum = pageObjNums[i]!;
    const contentNum = pageNum + 1;
    const body = ['BT', '/F1 10 Tf', '14 TL', '50 800 Td', ...pageLines.map((l) => `(${escapePdfText(l)}) '`), 'ET'].join('\n');
    objects[pageNum] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>`;
    objects[contentNum] = `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`;
  });

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = Buffer.byteLength(out, 'latin1');
    out += `${n} 0 obj\n${objects[n]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objects.length; n++) out += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
