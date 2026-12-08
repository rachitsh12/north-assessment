import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnalysisListItem, AnalysisResult, HealthInfo } from './types';
import { createAnalysis, getAnalysis, getHealth, listAnalyses } from './lib/api';
import { UploadPanel } from './components/UploadPanel';
import { InstructionInput } from './components/InstructionInput';
import { Results } from './components/Results';

export function App() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<AnalysisListItem[]>([]);
  const abort = useRef<AbortController | null>(null);

  const refreshHistory = useCallback(() => {
    listAnalyses().then(setHistory).catch(() => undefined);
  }, []);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch(() => setError('Cannot reach the API server. Is it running on port 4000?'));
    refreshHistory();
    // Deep link: ?analysis=<id> opens a saved analysis.
    const id = new URLSearchParams(window.location.search).get('analysis');
    if (id) getAnalysis(id).then(setResult).catch((e: Error) => setError(e.message));
  }, [refreshHistory]);

  // Keep the URL in sync with the open analysis so it can be bookmarked or shared.
  useEffect(() => {
    if (result) window.history.replaceState(null, '', `?analysis=${result.id}`);
  }, [result]);

  const canSubmit = files.length > 0 && instruction.trim().length >= 5 && !loading;

  const submit = async () => {
    setLoading(true);
    setError(null);
    abort.current = new AbortController();
    try {
      const r = await createAnalysis(instruction.trim(), files, abort.current.signal);
      setResult(r);
      refreshHistory();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const openPrevious = async (id: string) => {
    setError(null);
    try {
      setResult(await getAnalysis(id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="layout">
      <header className="header">
        <div className="brand">
          <div className="logo" aria-hidden>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="13" y2="17" />
            </svg>
          </div>
          <div>
            <h1>Document Intelligence Workbench</h1>
            <p className="tagline">Compare documents and get findings traced back to their source.</p>
          </div>
        </div>
        {health && (
          <span className={`provider ${health.provider === 'mock' ? 'mock' : ''}`} title="LLM provider in use">
            <span className="dot" />
            {health.provider === 'mock' ? 'Mock AI · no API key' : health.provider.replace('anthropic:', 'Claude · ')}
          </span>
        )}
      </header>

      <main className="main">
        <div className="inputs">
          <UploadPanel files={files} onChange={setFiles} limits={health?.limits ?? null} disabled={loading} />
          <InstructionInput value={instruction} onChange={setInstruction} disabled={loading} />
          <div className="row">
            <button className="primary" disabled={!canSubmit} onClick={submit}>
              {loading ? 'Analysing…' : 'Analyse documents'}
            </button>
            {loading && (
              <button className="secondary" onClick={() => abort.current?.abort()}>
                Cancel
              </button>
            )}
          </div>
          {!loading && files.length === 0 && <span className="muted small">Add at least one document to begin.</span>}
          {!loading && files.length > 0 && instruction.trim().length < 5 && (
            <span className="muted small">Enter an instruction (at least 5 characters).</span>
          )}
          {error && <div className="alert error">{error}</div>}

          {history.length > 0 && (
            <section className="panel history">
              <h2>Recent analyses</h2>
              <ul>
                {history.map((h) => (
                  <li key={h.id}>
                    <button className="link-button" onClick={() => openPrevious(h.id)}>
                      {h.instruction.length > 64 ? h.instruction.slice(0, 64) + '…' : h.instruction}
                    </button>
                    <span className="meta">
                      {h.documentCount} docs · {h.status} · {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="output">
          {loading ? (
            <section className="panel loading" aria-live="polite">
              <div className="row">
                <div className="spinner" />
                <strong>Analysing {files.length} document(s)…</strong>
              </div>
              <ul className="stages">
                <li>Validating files and extracting text</li>
                <li>Extracting facts from each document separately</li>
                <li>Comparing facts across documents</li>
              </ul>
              <div className="skeleton" style={{ width: '90%' }} />
              <div className="skeleton" style={{ width: '75%' }} />
              <div className="skeleton" style={{ width: '82%' }} />
              <p className="muted small" style={{ marginTop: '1rem' }}>
                With a real LLM this can take up to a minute.
              </p>
            </section>
          ) : result ? (
            <Results key={result.id} result={result} />
          ) : (
            <section className="panel empty">
              <div className="empty-icon" aria-hidden>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </div>
              <h2>No analysis yet</h2>
              <p className="muted">Upload documents and describe what you want to find out.</p>
              <div className="how">
                <div>
                  <strong>1 · Extract</strong>
                  Each document is read on its own; every fact keeps a verbatim quote.
                </div>
                <div>
                  <strong>2 · Compare</strong>
                  AI reasons across the facts to find discrepancies and gaps.
                </div>
                <div>
                  <strong>3 · Trace</strong>
                  Every finding links back to its source document and evidence.
                </div>
              </div>
              <p className="muted small" style={{ marginTop: '1.5rem' }}>
                Tip: try the synthetic files in the repository's <code>samples/</code> folder.
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
