import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import type { LLMProvider } from './analysis/llm/provider.js';
import type { AnalysisRepository } from './db/repository.js';
import { analysesRouter } from './routes/analyses.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { ACCEPTED_EXTENSIONS } from './ingestion/validate.js';

export interface AppDeps {
  config: AppConfig;
  provider: LLMProvider;
  repo: AnalysisRepository;
}

/** Builds the Express app. Dependencies are injected so tests can use in-memory DB + mock LLM. */
export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: deps.config.clientOrigin }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      provider: deps.provider.name,
      limits: {
        maxFileSizeBytes: deps.config.maxFileSizeBytes,
        maxFiles: deps.config.maxFiles,
        acceptedExtensions: ACCEPTED_EXTENSIONS,
      },
    });
  });
  app.use('/api/analyses', analysesRouter(deps));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
