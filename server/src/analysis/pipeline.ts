import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config.js';
import type {
  AnalysisResult,
  CrossDocumentAnalysis,
  DocumentRecord,
  ExtractedFact,
  IncomingFile,
} from '../types.js';
import { validateFile } from '../ingestion/validate.js';
import { extractContent } from '../ingestion/extractors/index.js';
import { chunkText } from '../ingestion/chunk.js';
import { DocumentExtractionSchema, SynthesisSchema, type DocumentExtraction } from './schemas.js';
import type { LLMProvider } from './llm/provider.js';
import { AppError, errorMessage } from '../errors.js';

export type PipelineConfig = Pick<AppConfig, 'maxFileSizeBytes' | 'maxCharsPerChunk' | 'maxChunksPerDoc'>;

const PREVIEW_CHARS = 400;
const DOC_CONCURRENCY = 3;

/**
 * The analysis pipeline:
 *   validate -> extract -> chunk -> per-document fact extraction (LLM, isolated per document)
 *   -> quote verification -> cross-document synthesis over facts (LLM) -> reference checking.
 *
 * Document boundaries are kept throughout: the model never sees all raw text merged
 * together. IDs (D1, F1) are assigned by the server, not the model, so attribution
 * cannot be invented. Failures are contained per document wherever possible.
 */
export async function runAnalysis(
  instruction: string,
  files: IncomingFile[],
  provider: LLMProvider,
  config: PipelineConfig,
): Promise<AnalysisResult> {
  const warnings: string[] = [];
  const texts = new Map<string, string>(); // documentId -> full extracted text (never persisted)

  // 1 + 2. Validate and extract each file independently.
  const documents: DocumentRecord[] = await Promise.all(
    files.map(async (file, i): Promise<DocumentRecord> => {
      const id = `D${i + 1}`;
      const v = validateFile(file, config.maxFileSizeBytes);
      if (!v.ok) {
        return baseRecord(id, v.safeName, file.mimeType, file.buffer.length, { status: 'rejected', error: v.reason });
      }
      const { file: vf } = v;
      try {
        const extracted = await extractContent(vf.format, vf.buffer);
        texts.set(id, extracted.text);
        return {
          ...baseRecord(id, vf.safeName, vf.mimeType, vf.sizeBytes, { status: 'extracted', error: null }),
          format: vf.format,
          sha256: vf.sha256,
          pageCount: extracted.pageCount,
          textLength: extracted.text.length,
          notes: extracted.notes,
          textPreview: extracted.text.slice(0, PREVIEW_CHARS),
        };
      } catch (err) {
        return {
          ...baseRecord(id, vf.safeName, vf.mimeType, vf.sizeBytes, { status: 'unreadable', error: errorMessage(err) }),
          format: vf.format,
          sha256: vf.sha256,
        };
      }
    }),
  );

  // 3 + 4. Per-document fact extraction, isolated per document (and per chunk).
  const extractions = new Map<string, DocumentExtraction>();
  const readable = documents.filter((d) => d.status === 'extracted');
  await mapWithConcurrency(readable, DOC_CONCURRENCY, async (doc) => {
    const text = texts.get(doc.id)!;
    const plan = chunkText(text, config.maxCharsPerChunk, config.maxChunksPerDoc);
    if (plan.chunks.length > 1) {
      doc.notes.push(`Long document: analysed in ${plan.chunks.length} sections; facts were merged within this document.`);
    }
    if (plan.truncated) {
      doc.truncated = true;
      doc.notes.push(
        `Document is long: only the first ${plan.chunks.length} section(s) (~${(config.maxCharsPerChunk * plan.chunks.length).toLocaleString()} characters) were analysed.`,
      );
    }
    try {
      const parts: DocumentExtraction[] = [];
      for (const [chunkIndex, chunk] of plan.chunks.entries()) {
        const raw = await provider.extractFacts({
          documentId: doc.id,
          filename: doc.filename,
          text: chunk,
          chunkIndex,
          chunkCount: plan.chunks.length,
          instruction,
        });
        parts.push(DocumentExtractionSchema.parse(raw));
      }
      extractions.set(doc.id, mergeExtractions(parts));
      doc.status = 'analysed';
      doc.documentType = extractions.get(doc.id)!.documentType;
      doc.summary = extractions.get(doc.id)!.summary;
    } catch (err) {
      doc.status = 'analysis_failed';
      doc.error = `AI extraction failed: ${errorMessage(err)}`;
    }
  });

  // Assign fact IDs in document order and verify every quote against the source text.
  const facts: ExtractedFact[] = [];
  for (const doc of documents) {
    const ex = extractions.get(doc.id);
    if (!ex) continue;
    const haystack = normaliseForMatch(texts.get(doc.id)!);
    for (const f of ex.facts) {
      facts.push({
        id: `F${facts.length + 1}`,
        documentId: doc.id,
        field: f.field.trim(),
        value: f.value.trim(),
        category: f.category,
        sourceQuote: f.sourceQuote.trim(),
        quoteVerified: f.sourceQuote.trim().length > 0 && haystack.includes(normaliseForMatch(f.sourceQuote)),
      });
    }
  }
  const unverified = facts.filter((f) => !f.quoteVerified).length;
  if (unverified > 0) warnings.push(`${unverified} extracted fact(s) have a source quote that could not be found verbatim in the document.`);

  const base = {
    id: randomUUID(),
    instruction,
    provider: provider.name,
    createdAt: new Date().toISOString(),
    documents,
    facts,
    warnings,
  };

  const analysed = documents.filter((d) => d.status === 'analysed');
  if (analysed.length === 0) {
    return { ...base, status: 'failed', analysis: null, error: 'None of the uploaded documents could be read and analysed. See each document for the reason.' };
  }

  // 5. Cross-document synthesis over the per-document facts.
  try {
    const raw = await provider.synthesize({
      instruction,
      documents: analysed.map((d) => ({
        documentId: d.id,
        filename: d.filename,
        documentType: d.documentType ?? 'Document',
        summary: d.summary ?? '',
        facts: facts
          .filter((f) => f.documentId === d.id)
          .map(({ id, field, value, category, quoteVerified }) => ({ id, field, value, category, quoteVerified })),
      })),
      unavailable: documents
        .filter((d) => d.status !== 'analysed')
        .map((d) => ({ documentId: d.id, filename: d.filename, reason: d.error ?? d.status })),
    });
    const analysis = enforceProvenance(SynthesisSchema.parse(raw), documents, facts, warnings);
    return { ...base, status: 'completed', analysis, error: null };
  } catch (err) {
    const message = err instanceof AppError ? err.message : `Cross-document analysis failed: ${errorMessage(err)}`;
    return { ...base, status: 'failed', analysis: null, error: message };
  }
}

/**
 * Removes any document or fact IDs the model referenced that do not exist, and
 * records a warning. A finding left with no document reference is dropped.
 */
export function enforceProvenance(
  analysis: CrossDocumentAnalysis,
  documents: DocumentRecord[],
  facts: ExtractedFact[],
  warnings: string[],
): CrossDocumentAnalysis {
  const docIds = new Set(documents.map((d) => d.id));
  const factById = new Map(facts.map((f) => [f.id, f]));
  let droppedRefs = 0;
  let droppedFindings = 0;

  const keepDocs = (ids: string[]) => {
    const kept = [...new Set(ids)].filter((id) => docIds.has(id));
    droppedRefs += ids.length - kept.length;
    return kept;
  };
  const keepFacts = (ids: string[]) => {
    const kept = [...new Set(ids)].filter((id) => factById.has(id));
    droppedRefs += ids.length - kept.length;
    return kept;
  };
  /** Documents cited directly plus the documents that the cited facts come from. */
  const withFactDocs = (documentIds: string[], factIds: string[]) => [
    ...new Set([...documentIds, ...factIds.map((id) => factById.get(id)!.documentId)]),
  ];
  const hasSource = <T extends { documentIds: string[] }>(x: T) => {
    if (x.documentIds.length > 0) return true;
    droppedFindings++;
    return false;
  };

  const result: CrossDocumentAnalysis = {
    summary: analysis.summary,
    comparison: analysis.comparison.map((row) => ({
      ...row,
      values: row.values.filter((v) => {
        if (docIds.has(v.documentId)) return true;
        droppedRefs++;
        return false;
      }),
    })),
    discrepancies: analysis.discrepancies
      .map((d) => {
        const factIds = keepFacts(d.factIds);
        return { ...d, factIds, documentIds: withFactDocs(keepDocs(d.documentIds), factIds) };
      })
      .filter(hasSource),
    missingInformation: analysis.missingInformation.map((m) => ({
      ...m,
      missingFrom: keepDocs(m.missingFrom),
      foundIn: keepDocs(m.foundIn),
    })),
    insights: analysis.insights
      .map((i) => {
        const factIds = keepFacts(i.factIds);
        return { ...i, factIds, documentIds: withFactDocs(keepDocs(i.documentIds), factIds) };
      })
      .filter(hasSource),
  };

  if (droppedRefs > 0) warnings.push(`${droppedRefs} reference(s) to unknown documents/facts were removed from the AI output.`);
  if (droppedFindings > 0) warnings.push(`${droppedFindings} AI finding(s) without any valid source were discarded.`);
  return result;
}

function mergeExtractions(parts: DocumentExtraction[]): DocumentExtraction {
  if (parts.length === 1) return parts[0]!;
  const seen = new Set<string>();
  const facts = parts.flatMap((p) => p.facts).filter((f) => {
    const key = `${f.field.toLowerCase()}|${f.value.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    documentType: parts[0]!.documentType,
    summary: parts.map((p) => p.summary).join(' '),
    facts,
  };
}

function normaliseForMatch(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

function baseRecord(
  id: string,
  filename: string,
  mimeType: string,
  sizeBytes: number,
  state: Pick<DocumentRecord, 'status' | 'error'>,
): DocumentRecord {
  return {
    id,
    filename,
    format: null,
    mimeType,
    sizeBytes,
    sha256: null,
    ...state,
    pageCount: null,
    textLength: 0,
    truncated: false,
    documentType: null,
    summary: null,
    notes: [],
    textPreview: '',
  };
}

async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}
