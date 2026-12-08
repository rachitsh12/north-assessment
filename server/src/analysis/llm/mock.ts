import type { DocumentExtraction, Synthesis } from '../schemas.js';
import type { ExtractFactsInput, LLMProvider, SynthesisDocument, SynthesisInput } from './provider.js';
import type { FactCategory, Severity } from '../../types.js';

/**
 * Deterministic, rule-based stand-in for an LLM. It lets the whole application
 * run end-to-end without an API key (demos, CI, tests) and exercises exactly the
 * same pipeline, schemas and provenance checks as the real provider.
 *
 * Extraction: "Label: value" lines and CSV "header=value" cells become facts.
 * Synthesis: facts are grouped by normalised field name and compared across documents.
 */
export class MockProvider implements LLMProvider {
  readonly name = 'mock';

  async extractFacts(input: ExtractFactsInput): Promise<DocumentExtraction> {
    const lines = input.text.split('\n').map((l) => l.trim()).filter((l) => l && !/^\[Page \d+\]$/.test(l));
    const facts: DocumentExtraction['facts'] = [];

    for (const line of lines) {
      if (facts.length >= 60) break;
      const csv = /^Row (\d+): (.+)$/.exec(line);
      if (csv) {
        const cells = csv[2]!.split('; ');
        // Two-column "Field,Value" style CSV: treat each row as one labelled value.
        if (cells.length === 2) {
          const field = cells[0]!.slice(cells[0]!.indexOf('=') + 1).trim();
          const value = cells[1]!.slice(cells[1]!.indexOf('=') + 1).trim();
          if (field && value) facts.push({ field, value, category: categorise(field, value), sourceQuote: csv[2]! });
          continue;
        }
        for (const cell of cells) {
          const eq = cell.indexOf('=');
          if (eq <= 0) continue;
          const field = cell.slice(0, eq).trim();
          const value = cell.slice(eq + 1).trim();
          if (value) facts.push({ field: `${field} (row ${csv[1]})`, value, category: categorise(field, value), sourceQuote: cell });
        }
        continue;
      }
      const kv = /^([A-Za-z][A-Za-z0-9 /&()'.,-]{1,60}?)\s*:\s*(.{1,300})$/.exec(line);
      if (kv) {
        const field = kv[1]!.trim();
        const value = kv[2]!.trim();
        facts.push({ field, value, category: categorise(field, value), sourceQuote: line.slice(0, 200) });
      }
    }

    const heading = lines[0] ?? '';
    return {
      documentType: heading.length > 0 && heading.length <= 80 && !heading.includes(':') ? heading : 'Document',
      summary: `[Mock] ${input.filename} contains ${lines.length} lines of text, from which ${facts.length} labelled values were extracted.`,
      facts,
    };
  }

  async synthesize(input: SynthesisInput): Promise<Synthesis> {
    type Entry = { doc: SynthesisDocument; factId: string; field: string; value: string; category: FactCategory };
    const byField = new Map<string, Entry[]>();
    for (const doc of input.documents) {
      for (const f of doc.facts) {
        const key = normaliseField(f.field);
        if (!key) continue;
        const list = byField.get(key) ?? [];
        // Keep only the first value per document for a given field.
        if (!list.some((e) => e.doc.documentId === doc.documentId)) {
          list.push({ doc, factId: f.id, field: f.field, value: f.value, category: f.category });
        }
        byField.set(key, list);
      }
    }

    const allDocIds = input.documents.map((d) => d.documentId);
    const shared = [...byField.values()].filter((entries) => entries.length >= 2);

    const comparison: Synthesis['comparison'] = shared.map((entries) => ({
      attribute: entries[0]!.field,
      values: allDocIds.map((id) => ({ documentId: id, value: entries.find((e) => e.doc.documentId === id)?.value ?? null })),
      consistent: new Set(entries.map((e) => normaliseValue(e.value))).size === 1,
    }));

    const discrepancies: Synthesis['discrepancies'] = shared
      .filter((entries) => new Set(entries.map((e) => normaliseValue(e.value))).size > 1)
      .map((entries) => ({
        title: `${entries[0]!.field} differs across documents`,
        description: entries.map((e) => `${e.doc.documentId} states "${e.value}"`).join('; ') + '.',
        severity: severityFor(entries[0]!.category),
        documentIds: entries.map((e) => e.doc.documentId),
        factIds: entries.map((e) => e.factId),
      }));

    const missingInformation: Synthesis['missingInformation'] = shared
      .filter((entries) => entries.length < allDocIds.length)
      .map((entries) => {
        const foundIn = entries.map((e) => e.doc.documentId);
        return {
          item: entries[0]!.field,
          foundIn,
          missingFrom: allDocIds.filter((id) => !foundIn.includes(id)),
          note: 'Stated in some documents but not others.',
        };
      });

    const insights: Synthesis['insights'] = input.documents.map((d) => ({
      statement: `${d.documentId} (${d.filename}) is a "${d.documentType}" with ${d.facts.length} extracted values.`,
      documentIds: [d.documentId],
      factIds: [],
    }));
    for (const u of input.unavailable) {
      insights.push({ statement: `${u.documentId} (${u.filename}) could not be analysed: ${u.reason}`, documentIds: [u.documentId], factIds: [] });
    }

    const summary =
      `[Mock analysis: rule-based, no LLM was called] Compared ${input.documents.length} document(s) ` +
      `(${allDocIds.map((id) => `[${id}]`).join(', ')}) for: "${input.instruction}". ` +
      `${comparison.length} shared attribute(s) found, ${discrepancies.length} with conflicting values` +
      (discrepancies.length ? `: ${discrepancies.map((d) => d.title.replace(' differs across documents', '')).join(', ')}.` : '.');

    return { summary, comparison, discrepancies, missingInformation, insights };
  }
}

function categorise(field: string, value: string): FactCategory {
  const f = field.toLowerCase();
  if (/licen[cs]e|permit|registration no|reg\. no/.test(f)) return 'licence';
  if (/address|postcode|city|street/.test(f)) return 'address';
  if (/name|director|applicant|owner|company|entity/.test(f)) return 'identity';
  if (/date|expiry|expires|dob|period|deadline/.test(f) || /^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date';
  if (/revenue|amount|income|balance|profit|loss|debt|turnover|salary|£|\$|€|gbp|usd|eur|assets|liabilit/.test(f + ' ' + value.toLowerCase()))
    return 'financial';
  if (/must|shall|oblig|covenant|repay|term/.test(f)) return 'obligation';
  return 'other';
}

function severityFor(category: FactCategory): Severity {
  if (category === 'identity' || category === 'financial' || category === 'licence') return 'high';
  if (category === 'address' || category === 'date') return 'medium';
  return 'low';
}

export function normaliseField(field: string): string {
  return field.toLowerCase().replace(/\(row \d+\)/, '').replace(/[^a-z0-9]/g, '');
}

export function normaliseValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/\blimited\b/g, 'ltd')
    .replace(/\bpublic limited company\b/g, 'plc')
    .replace(/[^a-z0-9]/g, '');
}
