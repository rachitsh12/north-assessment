/**
 * API contract types. Mirrors server/src/types.ts (kept in sync manually; in a
 * larger codebase this would be a shared workspace package).
 */

export type SupportedFormat = 'pdf' | 'text' | 'csv';

/** Lifecycle of a single uploaded document through the pipeline. */
export type DocumentStatus =
  | 'rejected' // failed validation (type, size, content sniffing)
  | 'unreadable' // passed validation but text could not be extracted
  | 'extracted' // text extracted, awaiting analysis
  | 'analysed' // per-document fact extraction succeeded
  | 'analysis_failed'; // the LLM step for this document failed

export type FactCategory =
  | 'identity'
  | 'address'
  | 'date'
  | 'financial'
  | 'obligation'
  | 'licence'
  | 'other';

/**
 * A FACT: a value the model says it read in one specific document, with the
 * verbatim quote. `quoteVerified` is computed by the server (not the model) by
 * checking that the quote actually occurs in the extracted text.
 */
export interface ExtractedFact {
  id: string; // short label used for citation, e.g. "F3"
  documentId: string;
  field: string;
  value: string;
  category: FactCategory;
  sourceQuote: string;
  quoteVerified: boolean;
}

export interface DocumentRecord {
  id: string; // stable short label, e.g. "D1"
  filename: string;
  format: SupportedFormat | null;
  mimeType: string;
  sizeBytes: number;
  sha256: string | null;
  status: DocumentStatus;
  error: string | null;
  pageCount: number | null;
  textLength: number;
  truncated: boolean;
  documentType: string | null;
  summary: string | null;
  notes: string[];
  textPreview: string;
}

export type Severity = 'low' | 'medium' | 'high';

/** INTERPRETATIONS: produced by cross-document reasoning over facts. */
export interface ComparisonRow {
  attribute: string;
  values: { documentId: string; value: string | null }[];
  consistent: boolean;
}

export interface Discrepancy {
  title: string;
  description: string;
  severity: Severity;
  documentIds: string[];
  factIds: string[];
}

export interface MissingItem {
  item: string;
  missingFrom: string[];
  foundIn: string[];
  note: string;
}

export interface Insight {
  statement: string;
  documentIds: string[];
  factIds: string[];
}

export interface CrossDocumentAnalysis {
  summary: string;
  comparison: ComparisonRow[];
  discrepancies: Discrepancy[];
  missingInformation: MissingItem[];
  insights: Insight[];
}

export type AnalysisStatus = 'completed' | 'failed';

export interface AnalysisResult {
  id: string;
  instruction: string;
  status: AnalysisStatus;
  provider: string;
  createdAt: string;
  error: string | null;
  documents: DocumentRecord[];
  facts: ExtractedFact[];
  analysis: CrossDocumentAnalysis | null;
  /** Server-side checks on the model's output (dropped references, etc.). */
  warnings: string[];
}

export interface AnalysisListItem {
  id: string;
  instruction: string;
  status: string;
  createdAt: string;
  documentCount: number;
}

export interface HealthInfo {
  status: string;
  provider: string;
  limits: { maxFileSizeBytes: number; maxFiles: number; acceptedExtensions: string[] };
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
