import type { DocumentExtraction, Synthesis } from '../schemas.js';
import type { FactCategory } from '../../types.js';

export interface ExtractFactsInput {
  documentId: string;
  filename: string;
  text: string;
  chunkIndex: number; // 0-based
  chunkCount: number;
  instruction: string;
}

export interface SynthesisDocument {
  documentId: string;
  filename: string;
  documentType: string;
  summary: string;
  facts: { id: string; field: string; value: string; category: FactCategory; quoteVerified: boolean }[];
}

export interface SynthesisInput {
  instruction: string;
  documents: SynthesisDocument[];
  /** Documents the user uploaded that could not be analysed, so the model can mention the gap. */
  unavailable: { documentId: string; filename: string; reason: string }[];
}

/**
 * The pipeline only depends on this interface. Swapping providers (Anthropic,
 * mock, another vendor) needs no pipeline changes, and tests run on the mock.
 */
export interface LLMProvider {
  readonly name: string;
  /** Stage 1: read ONE document (chunk) in isolation and return facts with quotes. */
  extractFacts(input: ExtractFactsInput): Promise<DocumentExtraction>;
  /** Stage 2: reason across the per-document facts (never raw merged text). */
  synthesize(input: SynthesisInput): Promise<Synthesis>;
}
