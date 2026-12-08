import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  AnalysisResult,
  ComparisonRow,
  DocumentRecord,
  ExtractedFact,
  FactCategory,
  Severity,
} from '../types.js';

type Row = Record<string, SQLInputValue>;

const json = (v: unknown): string => JSON.stringify(v);
const parse = <T>(v: SQLInputValue | undefined, fallback: T): T =>
  typeof v === 'string' ? (JSON.parse(v) as T) : fallback;
const str = (v: SQLInputValue | undefined): string => (v == null ? '' : String(v));
const strOrNull = (v: SQLInputValue | undefined): string | null => (v == null ? null : String(v));
const numOrNull = (v: SQLInputValue | undefined): number | null => (v == null ? null : Number(v));

/** Persistence for analyses. All writes for one analysis happen in a single transaction. */
export class AnalysisRepository {
  constructor(private readonly db: DatabaseSync) {}

  save(result: AnalysisResult): void {
    const db = this.db;
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO analyses (id, instruction, status, provider, summary, comparison_json, warnings_json, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        result.id,
        result.instruction,
        result.status,
        result.provider,
        result.analysis?.summary ?? null,
        result.analysis ? json(result.analysis.comparison) : null,
        json(result.warnings),
        result.error,
        result.createdAt,
      );

      const insertDoc = db.prepare(
        `INSERT INTO documents (analysis_id, label, filename, format, mime_type, size_bytes, sha256, status, error,
           page_count, text_length, truncated, document_type, summary, notes_json, text_preview)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const d of result.documents) {
        insertDoc.run(
          result.id, d.id, d.filename, d.format, d.mimeType, d.sizeBytes, d.sha256, d.status, d.error,
          d.pageCount, d.textLength, d.truncated ? 1 : 0, d.documentType, d.summary, json(d.notes), d.textPreview,
        );
      }

      const insertFact = db.prepare(
        `INSERT INTO facts (analysis_id, label, document_label, field, value, category, source_quote, quote_verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const f of result.facts) {
        insertFact.run(result.id, f.id, f.documentId, f.field, f.value, f.category, f.sourceQuote, f.quoteVerified ? 1 : 0);
      }

      const insertFinding = db.prepare(
        `INSERT INTO findings (analysis_id, kind, title, description, severity, document_ids, fact_ids, extra_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const a = result.analysis;
      if (a) {
        for (const d of a.discrepancies) {
          insertFinding.run(result.id, 'discrepancy', d.title, d.description, d.severity, json(d.documentIds), json(d.factIds), '{}');
        }
        for (const m of a.missingInformation) {
          insertFinding.run(result.id, 'missing', m.item, m.note, null, json(m.missingFrom), '[]', json({ foundIn: m.foundIn }));
        }
        for (const i of a.insights) {
          insertFinding.run(result.id, 'insight', i.statement, i.statement, null, json(i.documentIds), json(i.factIds), '{}');
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  get(id: string): AnalysisResult | null {
    const row = this.db.prepare('SELECT * FROM analyses WHERE id = ?').get(id) as Row | undefined;
    if (!row) return null;

    const documents: DocumentRecord[] = (
      this.db.prepare('SELECT * FROM documents WHERE analysis_id = ? ORDER BY rowid').all(id) as Row[]
    ).map((d) => ({
      id: str(d.label),
      filename: str(d.filename),
      format: strOrNull(d.format) as DocumentRecord['format'],
      mimeType: str(d.mime_type),
      sizeBytes: Number(d.size_bytes),
      sha256: strOrNull(d.sha256),
      status: str(d.status) as DocumentRecord['status'],
      error: strOrNull(d.error),
      pageCount: numOrNull(d.page_count),
      textLength: Number(d.text_length),
      truncated: Number(d.truncated) === 1,
      documentType: strOrNull(d.document_type),
      summary: strOrNull(d.summary),
      notes: parse<string[]>(d.notes_json, []),
      textPreview: str(d.text_preview),
    }));

    const facts: ExtractedFact[] = (
      this.db.prepare('SELECT * FROM facts WHERE analysis_id = ? ORDER BY rowid').all(id) as Row[]
    ).map((f) => ({
      id: str(f.label),
      documentId: str(f.document_label),
      field: str(f.field),
      value: str(f.value),
      category: str(f.category) as FactCategory,
      sourceQuote: str(f.source_quote),
      quoteVerified: Number(f.quote_verified) === 1,
    }));

    const findings = this.db.prepare('SELECT * FROM findings WHERE analysis_id = ? ORDER BY id').all(id) as Row[];
    const status = str(row.status) as AnalysisResult['status'];

    return {
      id: str(row.id),
      instruction: str(row.instruction),
      status,
      provider: str(row.provider),
      createdAt: str(row.created_at),
      error: strOrNull(row.error),
      documents,
      facts,
      warnings: parse<string[]>(row.warnings_json, []),
      analysis:
        status === 'completed'
          ? {
              summary: str(row.summary),
              comparison: parse<ComparisonRow[]>(row.comparison_json, []),
              discrepancies: findings
                .filter((f) => f.kind === 'discrepancy')
                .map((f) => ({
                  title: str(f.title),
                  description: str(f.description),
                  severity: str(f.severity) as Severity,
                  documentIds: parse<string[]>(f.document_ids, []),
                  factIds: parse<string[]>(f.fact_ids, []),
                })),
              missingInformation: findings
                .filter((f) => f.kind === 'missing')
                .map((f) => ({
                  item: str(f.title),
                  note: str(f.description),
                  missingFrom: parse<string[]>(f.document_ids, []),
                  foundIn: parse<{ foundIn: string[] }>(f.extra_json, { foundIn: [] }).foundIn,
                })),
              insights: findings
                .filter((f) => f.kind === 'insight')
                .map((f) => ({
                  statement: str(f.title),
                  documentIds: parse<string[]>(f.document_ids, []),
                  factIds: parse<string[]>(f.fact_ids, []),
                })),
            }
          : null,
    };
  }

  listRecent(limit = 20): { id: string; instruction: string; status: string; createdAt: string; documentCount: number }[] {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.instruction, a.status, a.created_at, COUNT(d.label) AS document_count
         FROM analyses a LEFT JOIN documents d ON d.analysis_id = a.id
         GROUP BY a.id ORDER BY a.created_at DESC LIMIT ?`,
      )
      .all(limit) as Row[];
    return rows.map((r) => ({
      id: str(r.id),
      instruction: str(r.instruction),
      status: str(r.status),
      createdAt: str(r.created_at),
      documentCount: Number(r.document_count),
    }));
  }
}
