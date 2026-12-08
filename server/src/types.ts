/**
 * Domain types shared across the pipeline. These are also the API contract
 * that the client mirrors in client/src/types.ts.
 */

export type SupportedFormat = 'pdf' | 'text' | 'csv';

/** Lifecycle of a single uploaded document through the pipeline. */
export type DocumentStatus =
  | 'rejected' // failed validation (type, size, content sniffing)
  | 'unreadable' // passed validation but text could not be extracted
  | 'extracted' // text extracted, awaiting analysis
  | 'analysed' // per-document fact extraction succeeded
  | 'analysis_failed'; // the LLM step for this document failed

/** An uploaded file after validation, before extraction. */
export interface IncomingFile {
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ValidatedFile {
  safeName: string;
  format: SupportedFormat;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  buffer: Buffer;
}

export interface ExtractionResult {
  text: string;
  pageCount: number | null;
  /** Format-specific notes, e.g. "CSV: 12 rows x 5 columns". */
  notes: string[];
}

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
