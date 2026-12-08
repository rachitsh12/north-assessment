import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import { AnalysisRepository } from '../src/db/repository.js';
import { MockProvider } from '../src/analysis/llm/mock.js';

function makeApp() {
  const config = { ...loadConfig({}), databasePath: ':memory:', maxFileSizeBytes: 64 * 1024, maxFiles: 3 };
  const repo = new AnalysisRepository(openDatabase(':memory:'));
  return createApp({ config, provider: new MockProvider(), repo });
}

const formA = 'Application Form\nApplicant Name: Jane Example\nAnnual Income: GBP 52,000\n';
const formB = 'Payslip Summary\nApplicant Name: Jane Example\nAnnual Income: GBP 48,000\n';

describe('POST /api/analyses', () => {
  it('analyses uploaded documents, persists the result and returns it by id', async () => {
    const app = makeApp();
    const created = await request(app)
      .post('/api/analyses')
      .field('instruction', 'Identify inconsistencies between the documents')
      .attach('files', Buffer.from(formA), 'form.txt')
      .attach('files', Buffer.from(formB), 'payslip.txt')
      .expect(201);

    expect(created.body.status).toBe('completed');
    expect(created.body.analysis.discrepancies[0]).toMatchObject({
      title: 'Annual Income differs across documents',
      documentIds: ['D1', 'D2'],
    });

    const fetched = await request(app).get(`/api/analyses/${created.body.id}`).expect(200);
    expect(fetched.body).toEqual(created.body);

    const list = await request(app).get('/api/analyses').expect(200);
    expect(list.body.analyses[0]).toMatchObject({ id: created.body.id, documentCount: 2 });
  });

  it('validates the instruction and requires files', async () => {
    const app = makeApp();
    const noInstruction = await request(app).post('/api/analyses').attach('files', Buffer.from(formA), 'a.txt').expect(400);
    expect(noInstruction.body.error.code).toBe('VALIDATION_ERROR');

    const noFiles = await request(app).post('/api/analyses').field('instruction', 'Compare these').expect(400);
    expect(noFiles.body.error.code).toBe('NO_FILES');
  });

  it('enforces upload limits', async () => {
    const app = makeApp();
    const tooBig = await request(app)
      .post('/api/analyses')
      .field('instruction', 'Compare these')
      .attach('files', Buffer.alloc(65 * 1024, 'a'), 'big.txt')
      .expect(413);
    expect(tooBig.body.error.code).toBe('LIMIT_FILE_SIZE');

    let req = request(app).post('/api/analyses').field('instruction', 'Compare these');
    for (let i = 0; i < 4; i++) req = req.attach('files', Buffer.from(formA), `f${i}.txt`);
    const tooMany = await req.expect(400);
    expect(tooMany.body.error.code).toBe('LIMIT_FILE_COUNT');
  });

  it('returns 404 for unknown analyses and 400 for malformed ids', async () => {
    const app = makeApp();
    await request(app).get('/api/analyses/0b6f3a3e-6a8e-4c43-9a51-3f0d7b2f9c11').expect(404);
    await request(app).get('/api/analyses/not-a-uuid').expect(400);
  });
});
