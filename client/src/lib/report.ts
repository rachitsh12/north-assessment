import type { AnalysisResult } from '../types';

/** Renders an analysis as Markdown for the "Copy" button, preserving all source references. */
export function toMarkdown(r: AnalysisResult): string {
  const docName = new Map(r.documents.map((d) => [d.id, d.filename]));
  const cite = (ids: string[]) => (ids.length ? ids.map((id) => `${id} (${docName.get(id) ?? '?'})`).join(', ') : 'n/a');
  const out: string[] = [];

  out.push(`# Document analysis`, '', `**Instruction:** ${r.instruction}`, `**Generated:** ${r.createdAt} · **Model:** ${r.provider}`, '');
  out.push('## Documents', '');
  for (const d of r.documents) out.push(`- **${d.id}** ${d.filename} (${d.status}${d.error ? `: ${d.error}` : ''})`);
  out.push('');

  const a = r.analysis;
  if (a) {
    out.push('## Summary (AI interpretation)', '', a.summary, '');

    if (a.comparison.length) {
      const ids = r.documents.filter((d) => d.status === 'analysed').map((d) => d.id);
      out.push('## Comparison (AI interpretation)', '');
      out.push(`| Attribute | ${ids.map((id) => `${id} ${docName.get(id)}`).join(' | ')} | Consistent |`);
      out.push(`|---|${ids.map(() => '---').join('|')}|---|`);
      for (const row of a.comparison) {
        const cells = ids.map((id) => row.values.find((v) => v.documentId === id)?.value ?? '—');
        out.push(`| ${row.attribute} | ${cells.map(escapeCell).join(' | ')} | ${row.consistent ? 'Yes' : 'No'} |`);
      }
      out.push('');
    }

    if (a.discrepancies.length) {
      out.push('## Discrepancies (AI interpretation)', '');
      for (const d of a.discrepancies) {
        out.push(`- **[${d.severity.toUpperCase()}] ${d.title}**: ${d.description}`);
        out.push(`  - Sources: ${cite(d.documentIds)}${d.factIds.length ? `; evidence facts ${d.factIds.join(', ')}` : ''}`);
      }
      out.push('');
    }

    if (a.missingInformation.length) {
      out.push('## Missing information (AI interpretation)', '');
      for (const m of a.missingInformation) {
        out.push(`- **${m.item}**: missing from ${cite(m.missingFrom)}; found in ${cite(m.foundIn)}. ${m.note}`);
      }
      out.push('');
    }

    if (a.insights.length) {
      out.push('## Insights (AI interpretation)', '');
      for (const i of a.insights) out.push(`- ${i.statement} (Sources: ${cite(i.documentIds)})`);
      out.push('');
    }
  } else if (r.error) {
    out.push(`> Analysis failed: ${r.error}`, '');
  }

  if (r.facts.length) {
    out.push('## Extracted facts (from documents)', '');
    out.push('| ID | Document | Field | Value | Source quote | Quote verified |', '|---|---|---|---|---|---|');
    for (const f of r.facts) {
      out.push(
        `| ${f.id} | ${f.documentId} | ${escapeCell(f.field)} | ${escapeCell(f.value)} | "${escapeCell(f.sourceQuote)}" | ${f.quoteVerified ? 'Yes' : 'No'} |`,
      );
    }
    out.push('');
  }

  if (r.warnings.length) {
    out.push('## Validation warnings', '', ...r.warnings.map((w) => `- ${w}`), '');
  }
  return out.join('\n');
}

function escapeCell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}
