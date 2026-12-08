import type { AnalysisListItem, AnalysisResult, ApiErrorBody, HealthInfo } from '../types';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

async function handle<T>(res: Response): Promise<T> {
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    const details = Array.isArray(err?.details)
      ? ' ' + (err.details as { message?: string }[]).map((d) => d.message).filter(Boolean).join(' ')
      : '';
    throw new ApiError((err?.message ?? `Request failed (${res.status})`) + details, err?.code ?? 'HTTP_ERROR', res.status);
  }
  return body as T;
}

export async function getHealth(): Promise<HealthInfo> {
  return handle<HealthInfo>(await fetch('/api/health'));
}

export async function createAnalysis(instruction: string, files: File[], signal?: AbortSignal): Promise<AnalysisResult> {
  const form = new FormData();
  form.append('instruction', instruction);
  for (const f of files) form.append('files', f, f.name);
  return handle<AnalysisResult>(await fetch('/api/analyses', { method: 'POST', body: form, signal }));
}

export async function listAnalyses(): Promise<AnalysisListItem[]> {
  return (await handle<{ analyses: AnalysisListItem[] }>(await fetch('/api/analyses'))).analyses;
}

export async function getAnalysis(id: string): Promise<AnalysisResult> {
  return handle<AnalysisResult>(await fetch(`/api/analyses/${encodeURIComponent(id)}`));
}
