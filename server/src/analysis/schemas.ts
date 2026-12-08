import { z } from 'zod';

/**
 * Zod schemas for everything the LLM returns. They are used twice: converted to
 * JSON Schema to constrain the model's output (structured outputs), and to
 * validate the response at runtime regardless of provider (including the mock).
 *
 * Deliberately simple shapes (no optional fields, no numeric constraints) so they
 * map cleanly onto the structured-output JSON Schema subset.
 */

export const FactCategorySchema = z.enum(['identity', 'address', 'date', 'financial', 'obligation', 'licence', 'other']);

/** Stage 1 output: facts read from ONE document (or one chunk of it). */
export const DocumentExtractionSchema = z.object({
  documentType: z.string().describe('Short description of what this document is, e.g. "Loan application form"'),
  summary: z.string().describe('2-3 sentence factual summary of this document only'),
  facts: z
    .array(
      z.object({
        field: z.string().describe('Normalised attribute name, e.g. "Company name", "Annual revenue", "Licence number"'),
        value: z.string().describe('The value exactly as stated in the document'),
        category: FactCategorySchema,
        sourceQuote: z.string().describe('Verbatim excerpt from the document (max ~200 chars) containing the value'),
      }),
    )
    .describe('Facts explicitly stated in this document. Never infer or compute values.'),
});
export type DocumentExtraction = z.infer<typeof DocumentExtractionSchema>;

const SeveritySchema = z.enum(['low', 'medium', 'high']);

/** Stage 2 output: cross-document interpretation over the extracted facts. */
export const SynthesisSchema = z.object({
  summary: z.string().describe('Consolidated answer to the user instruction, citing documents as [D1], [D2]'),
  comparison: z
    .array(
      z.object({
        attribute: z.string(),
        values: z.array(z.object({ documentId: z.string(), value: z.string().nullable() })),
        consistent: z.boolean(),
      }),
    )
    .describe('One row per attribute compared across documents; value null if the document does not state it'),
  discrepancies: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      severity: SeveritySchema,
      documentIds: z.array(z.string()),
      factIds: z.array(z.string()).describe('IDs of the facts (e.g. F3) that evidence this discrepancy'),
    }),
  ),
  missingInformation: z.array(
    z.object({
      item: z.string(),
      missingFrom: z.array(z.string()).describe('Document IDs that should contain this but do not'),
      foundIn: z.array(z.string()).describe('Document IDs that do contain it, if any'),
      note: z.string(),
    }),
  ),
  insights: z.array(
    z.object({
      statement: z.string(),
      documentIds: z.array(z.string()),
      factIds: z.array(z.string()),
    }),
  ),
});
export type Synthesis = z.infer<typeof SynthesisSchema>;
