import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { LLMProvider } from '../analysis/llm/provider.js';
import type { AnalysisRepository } from '../db/repository.js';
import { runAnalysis } from '../analysis/pipeline.js';
import { AppError } from '../errors.js';

const CreateAnalysisBody = z.object({
  instruction: z
    .string({ error: 'An analysis instruction is required.' })
    .trim()
    .min(5, 'Instruction must be at least 5 characters.')
    .max(2000, 'Instruction must be at most 2000 characters.'),
});

const IdParam = z.object({ id: z.uuid('Invalid analysis id.') });

export function analysesRouter(deps: { config: AppConfig; provider: LLMProvider; repo: AnalysisRepository }): Router {
  const { config, provider, repo } = deps;
  const router = Router();

  // Files are held in memory only (never written to disk) and discarded after the request.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxFileSizeBytes,
      files: config.maxFiles,
      fields: 5,
      fieldSize: 10 * 1024,
      parts: config.maxFiles + 5,
    },
  });

  router.post('/', upload.array('files', config.maxFiles), async (req, res) => {
    const { instruction } = CreateAnalysisBody.parse(req.body ?? {});
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      throw new AppError(400, 'NO_FILES', 'Upload at least one document.');
    }

    const result = await runAnalysis(
      instruction,
      files.map((f) => ({ originalName: f.originalname, mimeType: f.mimetype, buffer: f.buffer })),
      provider,
      config,
    );
    repo.save(result);
    res.status(201).json(result);
  });

  router.get('/', (_req, res) => {
    res.json({ analyses: repo.listRecent(20) });
  });

  router.get('/:id', (req, res) => {
    const { id } = IdParam.parse(req.params);
    const result = repo.get(id);
    if (!result) throw new AppError(404, 'NOT_FOUND', 'Analysis not found.');
    res.json(result);
  });

  return router;
}
