interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

const EXAMPLES = [
  'Compare the information across all uploaded documents.',
  'Identify inconsistencies between the application form and supporting documents.',
  'Extract key dates, obligations, financial values, and missing information.',
  'Compare the financial position of the companies represented in the documents.',
  'Highlight discrepancies in names, addresses, licence details, or revenue figures.',
];

export const MAX_INSTRUCTION = 2000;

export function InstructionInput({ value, onChange, disabled }: Props) {
  return (
    <section className="panel">
      <h2>2. Analysis instruction</h2>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_INSTRUCTION}
        rows={3}
        disabled={disabled}
        placeholder="Describe the analysis you need, e.g. highlight discrepancies in names, addresses and revenue figures."
      />
      <div className="row space-between">
        <div className="chips">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="chip" disabled={disabled} onClick={() => onChange(ex)}>
              {ex}
            </button>
          ))}
        </div>
        <span className="muted small">
          {value.length}/{MAX_INSTRUCTION}
        </span>
      </div>
    </section>
  );
}
