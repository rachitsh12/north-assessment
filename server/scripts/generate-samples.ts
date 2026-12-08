/**
 * Generates the synthetic sample documents in /samples. All names, numbers,
 * addresses and identifiers are fictitious. Run: npm run samples --workspace server
 *
 * Deliberate discrepancies planted across the set:
 *  - Registered address: 12 vs 14 Harbour Road
 *  - Annual revenue: GBP 1,250,000 (form) vs GBP 980,000 (profile) vs GBP 1,250,000 (financials)
 *  - Licence expiry: 2027-03-31 (form) vs 2026-03-31 (profile)
 *  - Director name spelling: Priya Sharma vs Priya Sharme
 *  - Missing: company registration number absent from the financial summary,
 *    VAT number only in the application form
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPdf } from './pdf-writer.js';

const outDir = fileURLToPath(new URL('../../samples/', import.meta.url));
const invalidDir = join(outDir, 'invalid');
mkdirSync(invalidDir, { recursive: true });

const write = (name: string, data: string | Buffer) => {
  writeFileSync(join(outDir, name), data);
  console.log('wrote', join('samples', name));
};

// 1. Application form (PDF)
write(
  'loan_application_form.pdf',
  buildPdf(
    [
      'Business Loan Application Form',
      'Reference: APP-2026-00417 (SYNTHETIC TEST DATA)',
      '',
      'Section A - Applicant Business',
      'Company Name: Northwind Trading Ltd',
      'Company Registration Number: 09876543',
      'VAT Number: GB 123 4567 89',
      'Registered Address: 12 Harbour Road, Bristol, BS1 4AA',
      'Date of Incorporation: 2015-06-02',
      'Director: Priya Sharma',
      'Director Date of Birth: 1984-11-23',
      '',
      'Section B - Licensing',
      'Licence Type: Consumer Credit Licence',
      'Licence Number: CCL-448213',
      'Licence Expiry: 2027-03-31',
      '',
      'Section C - Financials (last financial year)',
      'Annual Revenue: GBP 1,250,000',
      'Net Profit: GBP 180,000',
      'Existing Debt: GBP 95,000',
      '',
      'Section D - Loan Request',
      'Loan Amount Requested: GBP 250,000',
      'Loan Term: 60 months',
      'Purpose: Purchase of warehouse equipment',
      'Repayment Obligation: Monthly repayments due on the 1st of each month',
      '',
      'Declaration: I confirm the information above is accurate.',
      'Signed: Priya Sharma',
      'Date of Application: 2026-10-14',
    ],
    'Business Loan Application Form',
  ),
);

// 2. Company profile (plain text)
write(
  'company_profile.txt',
  [
    'Company Profile',
    'Prepared by: Northwind Trading Limited (SYNTHETIC TEST DATA)',
    '',
    'Company Name: Northwind Trading Limited',
    'Company Registration Number: 09876543',
    'Registered Address: 14 Harbour Road, Bristol, BS1 4AA',
    'Director: Priya Sharme',
    'Licence Number: CCL-448213',
    'Licence Expiry: 2026-03-31',
    'Annual Revenue: GBP 980,000',
    'Employees: 23',
    '',
    'Northwind Trading is a wholesale distributor of kitchen equipment serving',
    'independent restaurants across the South West of England. The company',
    'operates from a single warehouse and plans to expand storage capacity.',
    '',
  ].join('\n'),
);

// 3. Financial summary (key/value CSV)
write(
  'financial_summary.csv',
  [
    'Field,Value',
    'Company Name,Northwind Trading Ltd',
    'Financial Year End,2026-03-31',
    'Annual Revenue,"GBP 1,250,000"',
    'Net Profit,"GBP 142,000"',
    'Total Assets,"GBP 610,000"',
    'Total Liabilities,"GBP 275,000"',
    'Existing Debt,"GBP 95,000"',
    'Auditor,Example & Co Chartered Accountants',
    '',
  ].join('\n'),
);

// 4. Bank statement (transaction CSV)
write(
  'bank_statement_sept_2026.csv',
  [
    'Date,Description,Debit,Credit,Balance',
    '2026-09-01,Opening balance,,,"41,250.00"',
    '2026-09-03,Customer payment - Harbourside Bistro,,"12,400.00","53,650.00"',
    '2026-09-05,Supplier - Steelware Imports,"18,900.00",,"34,750.00"',
    '2026-09-12,Payroll,"21,300.00",,"13,450.00"',
    '2026-09-18,Customer payment - Old Mill Kitchen,,"9,800.00","23,250.00"',
    '2026-09-25,Loan repayment - Existing facility,"2,100.00",,"21,150.00"',
    '2026-09-30,Closing balance,,,"21,150.00"',
    '',
  ].join('\n'),
);

// 5. A second company, for "compare the financial position of the companies"
write(
  'competitor_annual_report.pdf',
  buildPdf(
    [
      'Annual Report 2026 - Summary (SYNTHETIC TEST DATA)',
      'Company Name: Southgate Catering Supplies plc',
      'Registered Address: 3 Mill Lane, Exeter, EX1 2AB',
      'Annual Revenue: GBP 4,800,000',
      'Net Profit: GBP 410,000',
      'Total Assets: GBP 2,950,000',
      'Total Liabilities: GBP 1,720,000',
      'Employees: 61',
      'Financial Year End: 2026-03-31',
    ],
    'Annual Report 2026',
  ),
);

// 6. Long document to demonstrate chunking (~70k characters)
const clauses: string[] = ['Master Supply Agreement - Terms and Conditions (SYNTHETIC TEST DATA)', ''];
for (let i = 1; i <= 220; i++) {
  clauses.push(
    `Clause ${i}. The Supplier shall deliver goods within ${(i % 9) + 3} business days of a valid purchase order. ` +
      `The Buyer must pay each invoice within 30 days. Late payments accrue interest at 4% above base rate. ` +
      `Either party may terminate this clause on ${(i % 4) + 1} months written notice.`,
    '',
  );
}
clauses.push('Effective Date: 2026-01-01', 'Governing Law: England and Wales');
write('long_supply_agreement.txt', clauses.join('\n'));

// Invalid / edge-case files for testing graceful handling
writeFileSync(join(invalidDir, 'not_really_a_pdf.pdf'), 'This is plain text pretending to be a PDF.');
writeFileSync(join(invalidDir, 'corrupted.pdf'), '%PDF-1.7\n1 0 obj << /Type /Catalog >> broken stream without xref');
writeFileSync(join(invalidDir, 'image_only.pdf'), buildPdf([]));
writeFileSync(join(invalidDir, 'binary_disguised.csv'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]));
writeFileSync(join(invalidDir, 'spreadsheet.xlsx'), Buffer.from('PK\u0003\u0004 fake xlsx'));
console.log('wrote samples/invalid/* (5 edge-case files)');
