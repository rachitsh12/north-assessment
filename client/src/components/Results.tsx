import { useMemo, useState } from 'react';
import type { AnalysisResult, DocumentRecord, ExtractedFact } from '../types';
import { CopyButton } from './CopyButton';
import { toMarkdown } from '../lib/report';

type Tab = 'summary' | 'comparison' | 'discrepancies' | 'missing' | 'facts' | 'documents';

interface Lookup {
  docs: Map<string, DocumentRecord>;
  facts: Map<string, ExtractedFact>;
}

/** Badge showing which document supports a finding; hover for the filename. */
function DocRefs({ ids, lookup }: { ids: string[]; lookup: Lookup }) {
  if (ids.length === 0) return <span className="muted small">no source</span>;
  return (
    <span className="refs">
      {ids.map((id) => (
        <span key={id} className="doc-badge" title={lookup.docs.get(id)?.filename ?? id}>
          {id} · {lookup.docs.get(id)?.filename ?? 'unknown'}
        </span>
      ))}
    </span>
  );
}

/** Evidence chips linking an interpretation back to extracted facts and their verbatim quotes. */
function FactRefs({ ids, lookup }: { ids: string[]; lookup: Lookup }) {
  if (ids.length === 0) return null;
  return (
    <div className="evidence">
      <span className="evidence-title">Evidence from documents</span>
      {ids.map((id) => {
        const f = lookup.facts.get(id);
        if (!f) return null;
        return (
          <div key={id} className="evidence-item">
            <span className="fact-badge">{id}</span>
            <span className="doc-badge small">{f.documentId}</span>
            <span>
              <strong>{f.field}:</strong> {f.value}
            </span>
            <q className={f.quoteVerified ? 'quote' : 'quote unverified'} title={f.quoteVerified ? 'Quote verified in source' : 'Quote NOT found verbatim in source'}>
              {f.sourceQuote}
            </q>
          </div>
        );
      })}
    </div>
  );
}

function KindLabel({ kind }: { kind: 'fact' | 'ai' }) {
  return kind === 'fact' ? (
    <div>
      <span className="kind kind-fact">Extracted fact</span>
      <span className="kind-hint">Read directly from one document; quotes checked by the server</span>
    </div>
  ) : (
    <div>
      <span className="kind kind-ai">AI interpretation</span>
      <span className="kind-hint">Reasoned across extracted facts; verify before relying on it</span>
    </div>
  );
}

export function Results({ result }: { result: AnalysisResult }) {
  const [tab, setTab] = useState<Tab>(result.analysis?.discrepancies.length ? 'discrepancies' : 'summary');
  const lookup = useMemo<Lookup>(
    () => ({
      docs: new Map(result.documents.map((d) => [d.id, d])),
      facts: new Map(result.facts.map((f) => [f.id, f])),
    }),
    [result],
  );
  const a = result.analysis;
  const analysedDocs = result.documents.filter((d) => d.status === 'analysed');

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'comparison', label: 'Comparison', count: a?.comparison.length },
    { id: 'discrepancies', label: 'Discrepancies', count: a?.discrepancies.length },
    { id: 'missing', label: 'Missing info', count: a?.missingInformation.length },
    { id: 'facts', label: 'Extracted facts', count: result.facts.length },
    { id: 'documents', label: 'Documents', count: result.documents.length },
  ];

  return (
    <section className="panel results">
      <div className="results-header">
        <div>
          <h2>Analysis results</h2>
          <p className="muted small">
            {new Date(result.createdAt).toLocaleString()} · <code>{result.provider}</code>
            {result.provider === 'mock' && ' · rule-based demo mode, no LLM'}
          </p>
        </div>
        <div className="row">
          <CopyButton label="Copy Markdown" getText={() => toMarkdown(result)} />
          <CopyButton label="Copy JSON" getText={() => JSON.stringify(result, null, 2)} />
        </div>
      </div>
      <p className="instruction-quote">{result.instruction}</p>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">Documents</div>
          <div className="stat-value">
            {analysedDocs.length}
            <span className="muted small"> / {result.documents.length}</span>
          </div>
          <div className="stat-sub">
            {result.documents.length - analysedDocs.length > 0
              ? `${result.documents.length - analysedDocs.length} not analysed`
              : 'all analysed'}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Facts extracted</div>
          <div className="stat-value">{result.facts.length}</div>
          <div className="stat-sub">{result.facts.filter((f) => f.quoteVerified).length} quotes verified</div>
        </div>
        <div className={`stat ${a && a.discrepancies.length > 0 ? 'alert-stat' : ''}`}>
          <div className="stat-label">Discrepancies</div>
          <div className="stat-value">{a?.discrepancies.length ?? 0}</div>
          <div className="stat-sub">{a?.discrepancies.filter((d) => d.severity === 'high').length ?? 0} high severity</div>
        </div>
        <div className="stat">
          <div className="stat-label">Missing items</div>
          <div className="stat-value">{a?.missingInformation.length ?? 0}</div>
          <div className="stat-sub">across {analysedDocs.length} document(s)</div>
        </div>
      </div>

      {result.status === 'failed' && <div className="alert error">{result.error}</div>}
      {result.warnings.length > 0 && (
        <div className="alert warn">
          <strong>Output checks:</strong>
          <ul>
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <nav className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count !== undefined && <span className="count">{t.count}</span>}
          </button>
        ))}
      </nav>

      <div className="tab-body">
        {tab === 'summary' && (
          <div>
            <KindLabel kind="ai" />
            <p className="summary">{a?.summary ?? 'No summary available.'}</p>
            {a && a.insights.length > 0 && (
              <>
                <h3>Insights</h3>
                <ul className="findings">
                  {a.insights.map((i, idx) => (
                    <li key={idx}>
                      <p>{i.statement}</p>
                      <DocRefs ids={i.documentIds} lookup={lookup} />
                      <FactRefs ids={i.factIds} lookup={lookup} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {tab === 'comparison' && (
          <div>
            <KindLabel kind="ai" />
            {!a || a.comparison.length === 0 ? (
              <p className="muted">No comparable attributes.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Attribute</th>
                      {analysedDocs.map((d) => (
                        <th key={d.id}>
                          <span className="doc-badge">{d.id}</span> {d.filename}
                        </th>
                      ))}
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.comparison.map((row, idx) => (
                      <tr key={idx} className={row.consistent ? '' : 'inconsistent'}>
                        <td>
                          <strong>{row.attribute}</strong>
                        </td>
                        {analysedDocs.map((d) => {
                          const v = row.values.find((x) => x.documentId === d.id)?.value;
                          return <td key={d.id}>{v ?? <span className="muted">not stated</span>}</td>;
                        })}
                        <td>{row.consistent ? <span className="pill-ok">Consistent</span> : <span className="pill-bad">Mismatch</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'discrepancies' && (
          <div>
            <KindLabel kind="ai" />
            {!a || a.discrepancies.length === 0 ? (
              <p className="muted">No discrepancies found.</p>
            ) : (
              <ul className="findings">
                {a.discrepancies.map((d, idx) => (
                  <li key={idx} className={`sev-${d.severity}`}>
                    <div className="row">
                      <span className={`severity ${d.severity}`}>{d.severity}</span>
                      <strong>{d.title}</strong>
                    </div>
                    <p>{d.description}</p>
                    <DocRefs ids={d.documentIds} lookup={lookup} />
                    <FactRefs ids={d.factIds} lookup={lookup} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'missing' && (
          <div>
            <KindLabel kind="ai" />
            {!a || a.missingInformation.length === 0 ? (
              <p className="muted">No missing information identified.</p>
            ) : (
              <ul className="findings">
                {a.missingInformation.map((m, idx) => (
                  <li key={idx}>
                    <strong>{m.item}</strong>
                    <p>{m.note}</p>
                    <div className="small">
                      Missing from: <DocRefs ids={m.missingFrom} lookup={lookup} />
                    </div>
                    {m.foundIn.length > 0 && (
                      <div className="small">
                        Found in: <DocRefs ids={m.foundIn} lookup={lookup} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'facts' && (
          <div>
            <KindLabel kind="fact" />
            <p className="muted small">
              Each value was extracted from a single document in isolation. The quote is checked by the server against the
              extracted text: ✓ = found verbatim.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Source</th>
                    <th>Field</th>
                    <th>Value</th>
                    <th>Category</th>
                    <th>Source quote</th>
                  </tr>
                </thead>
                <tbody>
                  {result.facts.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <span className="fact-badge">{f.id}</span>
                      </td>
                      <td>
                        <DocRefs ids={[f.documentId]} lookup={lookup} />
                      </td>
                      <td>{f.field}</td>
                      <td>{f.value}</td>
                      <td className="muted">{f.category}</td>
                      <td>
                        <span className={f.quoteVerified ? 'ok' : 'bad'} title={f.quoteVerified ? 'Verified' : 'Not found verbatim'}>
                          {f.quoteVerified ? '✓' : '✗'}
                        </span>{' '}
                        <q className="quote">{f.sourceQuote}</q>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'documents' && (
          <ul className="findings">
            {result.documents.map((d) => (
              <li key={d.id}>
                <div className="row">
                  <span className="doc-badge">{d.id}</span>
                  <strong>{d.filename}</strong>
                  <span className={`status status-${d.status}`}>{d.status.replace('_', ' ')}</span>
                </div>
                {d.error && <p className="bad">{d.error}</p>}
                {d.documentType && (
                  <p>
                    <strong>{d.documentType}</strong> · {d.summary}
                  </p>
                )}
                <p className="muted small">
                  {d.format ?? 'unknown format'} · {d.sizeBytes.toLocaleString()} bytes
                  {d.pageCount != null && ` · ${d.pageCount} page(s)`}
                  {d.textLength > 0 && ` · ${d.textLength.toLocaleString()} chars extracted`}
                  {d.sha256 && ` · sha256 ${d.sha256.slice(0, 12)}…`}
                </p>
                {d.notes.map((n) => (
                  <p key={n} className={d.truncated ? 'warn-text small' : 'muted small'}>
                    {n}
                  </p>
                ))}
                {d.textPreview && (
                  <details>
                    <summary className="small">Extracted text preview</summary>
                    <pre>{d.textPreview}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
