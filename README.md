# Multi-Document Intelligence Workbench

Upload several documents, describe the analysis you need, and get a structured, **source-attributed** result: a comparison table, discrepancies, missing information, insights and a consolidated summary. Each finding cites the document(s) and the extracted facts that support it.

- **Frontend:** React 19 + TypeScript (Vite)
- **Backend:** Node.js + Express 5 + TypeScript
- **Database:** SQLite via Node's built-in `node:sqlite` (no native build step)
- **Document processing:** `pdf-parse` (PDF), `papaparse` (CSV), native UTF-8 (TXT/MD)
- **LLM:** Anthropic Claude via structured outputs, or a deterministic **mock provider** when no API key is set

![Results view: discrepancies with source documents and verbatim evidence](docs/screenshot.png)

---

## Quick start

Requirements: **Node.js 24+** (for `node:sqlite`; developed on Node 26).

```bash
npm install
cp .env.example .env          # optional: add ANTHROPIC_API_KEY to use Claude
npm run dev                   # API on :4000, web app on http://localhost:5173
```

Open http://localhost:5173, drop in files from [`samples/`](samples/), pick an example instruction and click **Analyse documents**.

Without `ANTHROPIC_API_KEY` the app runs in **mock mode**: a rule-based provider that goes through the same pipeline, schemas and provenance checks. The UI header shows which provider is active.

| Command | What it does |
|---|---|
| `npm run dev` | Run API and client together |
| `npm test` | Run the server test suite (Vitest + Supertest) |
| `npm run typecheck` | Type-check server and client |
| `npm run build` | Compile the server to `server/dist` and build the client to `client/dist` |
| `npm run samples` | Regenerate the synthetic sample documents |

The database file is created at `server/data/workbench.db` on first start. The schema lives in [`server/db/schema.sql`](server/db/schema.sql) and is applied automatically; it is idempotent.

---

## Architecture

```
client (React)                         server (Express)
─────────────────                      ──────────────────────────────────────────────────────
UploadPanel ─┐                         routes/analyses.ts   multer (memory only) + zod validation
Instruction ─┼─ POST /api/analyses ──▶      │
Results  ◀───┘   (multipart)                ▼
                                       analysis/pipeline.ts
                                        1. ingestion/validate.ts     allow-list, size, content sniffing, sanitised names
                                        2. ingestion/extractors/*    per-format registry (pdf | text | csv)
                                        3. ingestion/chunk.ts        paragraph-aware chunking for long documents
                                        4. LLMProvider.extractFacts  ONE document (chunk) at a time  →  FACTS
                                           server assigns D#/F# ids and verifies each quote verbatim
                                        5. LLMProvider.synthesize    across per-document facts only  →  INTERPRETATION
                                           enforceProvenance(): strips unknown doc/fact references
                                        6. db/repository.ts          one transaction: analyses, documents, facts, findings
```

### Why two stages (document boundaries and provenance)

Merging every document into one prompt makes attribution unreliable. Instead:

1. **Per-document extraction.** Each document, and each chunk of a long document, goes to the model **on its own**. The model returns facts (`field`, `value`, `category`, `sourceQuote`). The **server**, not the model, tags each fact with its document ID, then checks that `sourceQuote` appears verbatim in that document's extracted text (`quoteVerified`).
2. **Cross-document synthesis.** The model receives only the labelled facts (`D1/F3 Annual Revenue: GBP 1,250,000`), never the merged raw text, and must cite document and fact IDs. The server then drops any reference to an ID that doesn't exist and discards findings left with no valid source. Those removals are reported as warnings in the UI.

### Facts vs. AI interpretation

| | Where | Shown as |
|---|---|---|
| **Extracted facts** | `facts` table; one document each, with a verbatim quote and a server-computed `quoteVerified` | "Extracted fact" label and an ✓/✗ quote check |
| **AI interpretation** | summary, comparison, discrepancies, missing info, insights (`analyses`, `findings`) | "AI interpretation" label, with evidence chips linking back to facts and their quotes |

### Structured AI output

[`server/src/analysis/schemas.ts`](server/src/analysis/schemas.ts) defines Zod schemas that are used twice:

- converted to JSON Schema for Claude's `output_config.format`, so responses are constrained to the schema;
- re-validated at runtime for every provider, including the mock.

The `LLMProvider` interface ([`provider.ts`](server/src/analysis/llm/provider.ts)) isolates the vendor, so the pipeline has no dependency on Anthropic.

### Data model ([`schema.sql`](server/db/schema.sql))

`analyses` 1—* `documents` 1—* `facts`; `analyses` 1—* `findings` (discrepancy | missing | insight, with `document_ids` and `fact_ids`). Raw file bytes and full extracted text are **not** stored. Only metadata, a SHA-256 hash, a 400-character preview and the facts are kept.

---

## Completed functionality

- Multi-file upload (drag and drop), up to 10 files of 10 MB each (configurable)
- Formats: **PDF, TXT, MD, CSV** (CSV rows are rendered as `Row n: column=value; …` so values stay quotable)
- A user-defined instruction, with example prompts from the brief available as one-click chips
- Independent per-document analysis plus a collective cross-document analysis
- Results: consolidated summary, comparison table, discrepancy list (with severity), missing-information report, extracted key-value facts, and a per-document status view
- Every finding shows its source document(s), plus evidence facts with verbatim quotes
- Copy as Markdown or JSON
- Graceful handling of unsupported, disguised, corrupt, encrypted, image-only and empty files: each gets its own status and reason, and the other documents are still analysed
- Long documents are chunked within their document boundary. Any content beyond the limit is reported as truncated rather than silently dropped
- Analysis history (persisted), viewable later, with a shareable `?analysis=<id>` link
- Mock provider for running without an API key

### Requirements checklist

| Requirement in the brief | Where it is implemented |
|---|---|
| React, Node.js, TypeScript on both sides | [`client/`](client/), [`server/`](server/) (strict TS, npm workspaces) |
| Relational database | SQLite, [`server/db/schema.sql`](server/db/schema.sql), [`repository.ts`](server/src/db/repository.ts) |
| Document-processing library | `pdf-parse`, `papaparse`, [`ingestion/extractors/`](server/src/ingestion/extractors/) |
| LLM provider or mock | [`anthropic.ts`](server/src/analysis/llm/anthropic.ts), [`mock.ts`](server/src/analysis/llm/mock.ts) |
| Upload multiple documents, 2+ formats | [`UploadPanel.tsx`](client/src/components/UploadPanel.tsx): PDF, TXT, MD, CSV |
| User-defined analysis prompt | [`InstructionInput.tsx`](client/src/components/InstructionInput.tsx), validated in [`routes/analyses.ts`](server/src/routes/analyses.ts) |
| Analyse documents independently and collectively | [`pipeline.ts`](server/src/analysis/pipeline.ts): `extractFacts` per document, then `synthesize` |
| Comparison table, summary, discrepancies, missing info, key-value extraction | [`Results.tsx`](client/src/components/Results.tsx) tabs |
| Indicate which document supports each finding | D#/F# badges and evidence quotes; `enforceProvenance()` in [`pipeline.ts`](server/src/analysis/pipeline.ts) |
| Copy generated output | Copy Markdown / Copy JSON ([`report.ts`](client/src/lib/report.ts)) |
| Unsupported / unreadable / invalid documents | [`validate.ts`](server/src/ingestion/validate.ts), extractor errors, per-document status; try [`samples/invalid/`](samples/invalid/) |
| Structured AI output | Zod schemas in [`schemas.ts`](server/src/analysis/schemas.ts), sent as `output_config.format` and re-validated |
| Facts vs. AI interpretation | Separate tables and UI labels (see [Facts vs. AI interpretation](#facts-vs-ai-interpretation)) |
| Large documents | [`chunk.ts`](server/src/ingestion/chunk.ts): per-document chunking with explicit truncation notes |
| Synthetic documents | [`samples/`](samples/), generated by [`generate-samples.ts`](server/scripts/generate-samples.ts) |
| `.env.example`, schema, tests | [`.env.example`](.env.example), [`schema.sql`](server/db/schema.sql), [`server/test/`](server/test/) |

### Sample documents ([`samples/`](samples/), all synthetic)

| File | Purpose |
|---|---|
| `loan_application_form.pdf` | Application form (company, director, licence, financials, loan request) |
| `company_profile.txt` | Supporting document with planted discrepancies (address 12 vs 14 Harbour Road, director "Sharme", revenue, licence expiry) |
| `financial_summary.csv` | Key/value financials (net profit differs from the form; no registration number) |
| `bank_statement_sept_2026.csv` | Transaction-style CSV |
| `competitor_annual_report.pdf` | Second company, for "compare the financial position of the companies" |
| `long_supply_agreement.txt` | About 58k characters, analysed in several chunks; obligations and dates |
| `invalid/*` | Fake PDF, corrupt PDF, image-only PDF, binary disguised as CSV, `.xlsx`: each shows a different graceful failure |

Suggested demo: upload the first three files plus everything in `invalid/` with *"Highlight discrepancies in names, addresses, licence details, or revenue figures."*

---

## Tests

`npm test` runs 20 tests in [`server/test/`](server/test/):

- **`ingestion.test.ts`**: file validation (allow-list, content sniffing, size, filename sanitisation), PDF/CSV extraction, corrupt-PDF handling, chunking and truncation.
- **`pipeline.test.ts`**: end-to-end pipeline with the mock provider: document boundaries, correct attribution of discrepancies, "Ltd" vs "Limited" not flagged, mixed valid and invalid files. It also includes a **hallucinating provider** that fabricates quotes and cites non-existent documents and facts. The test asserts that the server marks the quotes unverified and strips the fake references. A per-document LLM failure is shown to stay contained to that document.
- **`api.test.ts`**: HTTP layer via Supertest with in-memory SQLite: create → persist → fetch, input validation, upload limits (413 / file count), 404 / 400.

---

## Assumptions

- Analysis runs synchronously in one HTTP request. That is acceptable for a handful of documents; see Productionisation.
- Documents are text-based. Scanned PDFs and images are detected and reported as unreadable (no OCR).
- Users are trusted single-tenant operators, so there is no authentication (see Security).
- Comparing attributes across documents depends on the model using consistent field names. The extraction prompt asks for normalised names, and synthesis reasons over meaning rather than exact field matches.
- Mock mode is meant for demos and tests. Its heuristics only understand `Label: value` lines and CSV columns.

## Known limitations

- **No OCR.** Image-only PDFs and image files are rejected or flagged rather than processed. Adding OCR means adding one extractor (e.g. `tesseract.js`, or Claude vision) and an entry in the registry.
- **No DOCX/XLSX support** yet. Same extension point.
- **Synchronous processing.** A large upload with a real LLM can take a minute or more, and closing the browser tab doesn't cancel the server-side work.
- **Quote verification is exact-match** (case- and whitespace-insensitive). A correct paraphrase is marked unverified.
- Very long documents are capped at `MAX_CHUNKS_PER_DOC × MAX_CHARS_PER_DOC` characters (4 × 40k by default). Anything beyond that is reported as truncated.
- Client types are kept in sync with server types by hand (`client/src/types.ts`).
- No in-app deletion of stored analyses.

## Security considerations

- **Uploads never touch disk.** Multer stores files in memory and they are discarded after the request, so there is no path traversal and no leftover files. Filenames are sanitised (path components, control characters and markup characters stripped; length capped) before storage or display.
- **Validation is layered:** extension allow-list → size and count limits (Multer) → **content sniffing** (PDF magic bytes; strict UTF-8 with no NUL bytes for text and CSV) → parser-level error handling. PDF parsing is capped at 200 pages.
- **Input validation** with Zod on the request body, route parameters and configuration. Error responses never include stack traces or internals.
- **Prompt injection:** document text is wrapped in `<document>` tags and the system prompt treats it as untrusted data. The more important control is structural: the model cannot assign provenance. The server owns every ID, verifies quotes and removes invented references.
- **Secrets** come only from the environment (`.env` is git-ignored). The API key never reaches the browser, because all LLM calls are server-side.
- **HTTP hardening:** `helmet`, CORS restricted to the configured client origin, `x-powered-by` disabled, a JSON body limit, and a cap on form fields and parts.
- **Data minimisation:** raw files and full text are not persisted. Only facts, metadata, a hash and a short preview are stored.
- **Not yet done** (needed for production): authentication and authorisation, rate limiting, malware scanning, encryption at rest, retention and deletion policies, and audit logging.

## How I would productionise it

1. **Asynchronous jobs.** `POST` would return a job ID. Workers on a queue (e.g. BullMQ or SQS) would run the pipeline, and the client would poll or receive server-sent events with per-document progress. Retries and timeouts would apply per stage.
2. **Storage.** Postgres instead of SQLite, with migrations (e.g. Drizzle or Prisma). Uploaded originals would go to encrypted object storage (S3 with KMS) under a retention policy, and only if originals are needed for audit.
3. **Security.** SSO/OIDC authentication, per-tenant data isolation, rate limits, antivirus scanning of uploads (e.g. ClamAV), PII redaction options, and audit logs of who analysed what.
4. **Ingestion.** OCR for scanned documents and images, DOCX/XLSX extractors, and running parsers in a sandboxed worker with memory and time limits.
5. **LLM operations.** Prompt versioning, an evaluation set of labelled synthetic document bundles to measure precision and recall of discrepancies, cost and latency tracking, prompt caching, and the Message Batches API for bulk runs.
6. **Observability.** Structured logs, OpenTelemetry tracing per pipeline stage, and metrics on failure rates by stage and format.
7. **Delivery.** Containerise both apps, add CI (typecheck, tests, build, dependency audit), a shared `@workbench/contracts` package for API types, and end-to-end UI tests with Playwright.

---

## AI tool disclosure

> **Candidate: edit this section so it accurately reflects your own work.**

- **Tool used:** Claude Code (Anthropic), as a pair-programming assistant for scaffolding, implementation, tests and documentation.
- **Decisions I made personally / directed:**
  - The overall design: a two-stage pipeline (isolated per-document fact extraction, then cross-document synthesis over facts only) instead of a single merged prompt.
  - Server-owned provenance: the server assigns document and fact IDs, checks quotes verbatim, and strips unknown references after synthesis.
  - Separating *extracted facts* from *AI interpretation* in the data model and the UI.
  - A provider interface with a deterministic mock, so the app and tests run without an API key.
  - SQLite through the built-in `node:sqlite` to avoid native build problems; storing no raw files.
  - Security posture: memory-only uploads, content sniffing, sanitised filenames, a fail-soft status for each document.
  - Which synthetic scenarios and planted discrepancies to use, and what to test.
- I reviewed, ran and verified all generated code. The tests and a manual end-to-end run against the sample documents were used to confirm the behaviour.
