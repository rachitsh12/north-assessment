import { useRef, useState, type DragEvent } from 'react';
import type { HealthInfo } from '../types';

interface Props {
  files: File[];
  onChange: (files: File[]) => void;
  limits: HealthInfo['limits'] | null;
  disabled: boolean;
}

const DEFAULT_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv'];

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Client-side checks only give fast feedback; the server re-validates everything
 * (including content sniffing) and is the source of truth.
 */
function clientWarning(file: File, limits: HealthInfo['limits'] | null): string | null {
  const exts = limits?.acceptedExtensions ?? DEFAULT_EXTENSIONS;
  const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
  if (!exts.includes(ext)) return `Unsupported type; the server will reject it`;
  if (limits && file.size > limits.maxFileSizeBytes) return `Larger than ${formatSize(limits.maxFileSizeBytes)}`;
  if (file.size === 0) return 'Empty file';
  return null;
}

export function UploadPanel({ files, onChange, limits, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const exts = limits?.acceptedExtensions ?? DEFAULT_EXTENSIONS;
  const maxFiles = limits?.maxFiles ?? 10;

  const add = (incoming: FileList | null) => {
    if (!incoming) return;
    const merged = [...files];
    for (const f of Array.from(incoming)) {
      if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
    }
    onChange(merged.slice(0, maxFiles));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) add(e.dataTransfer.files);
  };

  return (
    <section className="panel">
      <h2>1. Documents</h2>
      <div
        className={`dropzone ${dragging ? 'dragging' : ''} ${disabled ? 'disabled' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !disabled && input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !disabled && input.current?.click()}
      >
        <strong>Drop files here or click to browse</strong>
        <span className="muted">
          {exts.join(', ')} · up to {maxFiles} files
          {limits ? ` · max ${formatSize(limits.maxFileSizeBytes)} each` : ''}
        </span>
        <input
          ref={input}
          type="file"
          multiple
          accept={exts.join(',')}
          hidden
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => {
            const warning = clientWarning(f, limits);
            return (
              <li key={`${f.name}-${f.size}`}>
                <span className="doc-badge">D{i + 1}</span>
                <span className="file-name" title={f.name}>
                  {f.name}
                </span>
                <span className="muted">{formatSize(f.size)}</span>
                {warning && <span className="warn-text">{warning}</span>}
                <button
                  className="link-button"
                  disabled={disabled}
                  onClick={() => onChange(files.filter((_, j) => j !== i))}
                  aria-label={`Remove ${f.name}`}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
