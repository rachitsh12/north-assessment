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
  }, [refreshHistory]);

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
        <div>
          <h1>Multi-Document Intelligence Workbench</h1>
          <p className="muted">Upload documents, describe the analysis, and get source-attributed findings.</p>
        </div>
        {health && (
          <span className={`provider ${health.provider === 'mock' ? 'mock' : ''}`} title="LLM provider in use">
            {health.provider === 'mock' ? 'Mock AI (no API key)' : health.provider}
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
            {!loading && files.length === 0 && <span className="muted small">Add at least one document.</span>}
            {!loading && files.length > 0 && instruction.trim().length < 5 && (
              <span className="muted small">Enter an instruction (min 5 characters).</span>
            )}
          </div>
          {loading && (
            <p className="muted small">
              Each document is analysed separately, then the findings are compared across documents. This can take a minute
              with a real LLM.
            </p>
          )}
          {error && <div className="alert error">{error}</div>}

          {history.length > 0 && (
            <section className="panel history">
              <h2>Recent analyses</h2>
              <ul>
                {history.map((h) => (
                  <li key={h.id}>
                    <button className="link-button" onClick={() => openPrevious(h.id)}>
                      {h.instruction.length > 60 ? h.instruction.slice(0, 60) + '…' : h.instruction}
                    </button>
                    <span className="muted small">
                      {' '}
                      · {h.documentCount} docs · {h.status} · {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="output">
          {result ? (
            <Results key={result.id} result={result} />
          ) : (
            <section className="panel empty">
              <p className="muted">Results will appear here.</p>
              <p className="muted small">
                Tip: try the synthetic files in the repository's <code>samples/</code> folder.
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
