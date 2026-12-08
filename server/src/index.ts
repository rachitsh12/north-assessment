import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { AnalysisRepository } from './db/repository.js';
import { createProvider } from './analysis/llm/index.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const provider = createProvider(config);
const app = createApp({ config, provider, repo: new AnalysisRepository(db) });

const server = app.listen(config.port, () => {
  console.log(`Workbench API listening on http://localhost:${config.port} (LLM provider: ${provider.name})`);
  if (provider.name === 'mock') {
    console.log('ANTHROPIC_API_KEY is not set, so the deterministic mock provider is in use.');
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
