import { describe, expect, it } from 'vitest';
import { runAnalysis, type PipelineConfig } from '../src/analysis/pipeline.js';
import { MockProvider } from '../src/analysis/llm/mock.js';
import type { LLMProvider } from '../src/analysis/llm/provider.js';
import type { DocumentExtraction, Synthesis } from '../src/analysis/schemas.js';
import { buildPdf } from '../scripts/pdf-writer.js';

const config: PipelineConfig = { maxFileSizeBytes: 1024 * 1024, maxCharsPerChunk: 10_000, maxChunksPerDoc: 3 };
const txt = (originalName: string, content: string) => ({ originalName, mimeType: 'text/plain', buffer: Buffer.from(content) });

const applicationForm = buildPdf([
  'Business Loan Application Form',
  'Company Name: Northwind Trading Ltd',
  'Registered Address: 12 Harbour Road, Bristol, BS1 4AA',
  'Annual Revenue: GBP 1,250,000',
  'Licence Number: LIC-48213',
]);
const companyProfile = [
  'Company Profile',
  'Company Name: Northwind Trading Limited',
  'Registered Address: 14 Harbour Road, Bristol, BS1 4AA',
  'Annual Revenue: GBP 980,000',
].join('\n');

describe('runAnalysis (mock provider)', () => {
  it('keeps document boundaries, attributes every fact and flags real discrepancies', async () => {
    const result = await runAnalysis(
      'Highlight discrepancies in names, addresses, licence details or revenue',
      [
        { originalName: 'application.pdf', mimeType: 'application/pdf', buffer: applicationForm },
        txt('profile.txt', companyProfile),
      ],
      new MockProvider(),
      config,
    );

    expect(result.status).toBe('completed');
    expect(result.documents.map((d) => [d.id, d.status])).toEqual([
      ['D1', 'analysed'],
      ['D2', 'analysed'],
    ]);

    // Every fact belongs to exactly one document and its quote is found verbatim in that document.
    expect(result.facts.length).toBeGreaterThan(0);
    expect(result.facts.every((f) => ['D1', 'D2'].includes(f.documentId) && f.quoteVerified)).toBe(true);

    const titles = result.analysis!.discrepancies.map((d) => d.title);
    expect(titles).toContain('Registered Address differs across documents');
    expect(titles).toContain('Annual Revenue differs across documents');
    // "Ltd" vs "Limited" is a formatting difference, not a discrepancy.
    expect(titles).not.toContain('Company Name differs across documents');

    for (const d of result.analysis!.discrepancies) {
      expect(d.documentIds.sort()).toEqual(['D1', 'D2']);
      expect(d.factIds.length).toBe(2);
    }

    // Licence number appears only in the application form.
    const companyName = result.analysis!.comparison.find((r) => r.attribute === 'Company Name');
    expect(companyName?.consistent).toBe(true);
  });

  it('handles invalid and unreadable files gracefully alongside valid ones', async () => {
    const result = await runAnalysis(
      'Compare the documents',
      [
        txt('profile.txt', companyProfile),
        txt('malware.exe', 'MZ binary'),
        { originalName: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not really a pdf') },
        { originalName: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\ncorrupted') },
        txt('blank.txt', '   '),
      ],
      new MockProvider(),
      config,
    );

    expect(result.status).toBe('completed');
    const status = Object.fromEntries(result.documents.map((d) => [d.filename, d.status]));
    expect(status).toEqual({
      'profile.txt': 'analysed',
      'malware.exe': 'rejected',
      'fake.pdf': 'rejected',
      'broken.pdf': 'unreadable',
      'blank.txt': 'unreadable', // valid UTF-8 but no meaningful text
    });
    expect(result.documents.filter((d) => d.status !== 'analysed').every((d) => d.error)).toBe(true);
  });

  it('fails the analysis (without throwing) when no document is readable', async () => {
    const result = await runAnalysis('Compare', [txt('a.exe', 'x')], new MockProvider(), config);
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/None of the uploaded documents/);
    expect(result.analysis).toBeNull();
  });
});

describe('runAnalysis provenance enforcement', () => {
  /** A misbehaving "LLM" that fabricates quotes and cites documents/facts that do not exist. */
  class HallucinatingProvider implements LLMProvider {
    readonly name = 'hallucinating';
    async extractFacts(): Promise<DocumentExtraction> {
      return {
        documentType: 'Form',
        summary: 'A form.',
        facts: [
          { field: 'Company Name', value: 'Northwind Trading Limited', category: 'identity', sourceQuote: 'Company Name: Northwind Trading Limited' },
          { field: 'CEO', value: 'Alice', category: 'identity', sourceQuote: 'The CEO is Alice' }, // not in the text
        ],
      };
    }
    async synthesize(): Promise<Synthesis> {
      return {
        summary: 'Summary',
        comparison: [{ attribute: 'Company Name', values: [{ documentId: 'D1', value: 'x' }, { documentId: 'D9', value: 'y' }], consistent: false }],
        discrepancies: [
          { title: 'Real', description: '', severity: 'high', documentIds: ['D1', 'D7'], factIds: ['F1', 'F99'] },
          { title: 'Invented', description: '', severity: 'high', documentIds: ['D42'], factIds: [] },
        ],
        missingInformation: [],
        insights: [],
      };
    }
  }

  it('verifies quotes and strips references to documents or facts that do not exist', async () => {
    const result = await runAnalysis('Compare', [txt('profile.txt', companyProfile)], new HallucinatingProvider(), config);

    expect(result.facts.map((f) => f.quoteVerified)).toEqual([true, false]);
    expect(result.analysis!.comparison[0]!.values.map((v) => v.documentId)).toEqual(['D1']);
    expect(result.analysis!.discrepancies).toHaveLength(1);
    expect(result.analysis!.discrepancies[0]).toMatchObject({ title: 'Real', documentIds: ['D1'], factIds: ['F1'] });
    expect(result.warnings.join(' ')).toMatch(/could not be found verbatim/);
    expect(result.warnings.join(' ')).toMatch(/discarded/);
  });

  it('isolates a per-document AI failure to that document', async () => {
    const flaky = new MockProvider();
    const original = flaky.extractFacts.bind(flaky);
    flaky.extractFacts = async (input) => {
      if (input.filename === 'bad.txt') throw new Error('model timeout');
      return original(input);
    };
    const result = await runAnalysis(
      'Compare',
      [txt('good.txt', companyProfile), txt('bad.txt', companyProfile)],
      flaky,
      config,
    );
    expect(result.status).toBe('completed');
    expect(result.documents.map((d) => d.status)).toEqual(['analysed', 'analysis_failed']);
    expect(result.documents[1]!.error).toMatch(/model timeout/);
  });
});
