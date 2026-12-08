import { z } from 'zod';

/**
 * All runtime configuration is read once from the environment and validated,
 * so a bad value fails fast at startup instead of deep inside a request.
 */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
  DATABASE_PATH: z.string().min(1).default('./data/workbench.db'),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(50).default(10),
  MAX_FILES: z.coerce.number().int().positive().max(25).default(10),
  MAX_CHARS_PER_DOC: z.coerce.number().int().positive().default(40_000),
  MAX_CHUNKS_PER_DOC: z.coerce.number().int().positive().default(4),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
});

export type AppConfig = {
  port: number;
  anthropicApiKey: string | undefined;
  anthropicModel: string;
  databasePath: string;
  maxFileSizeBytes: number;
  maxFiles: number;
  maxCharsPerChunk: number;
  maxChunksPerDoc: number;
  clientOrigin: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  return {
    port: parsed.PORT,
    anthropicApiKey: parsed.ANTHROPIC_API_KEY?.trim() || undefined,
    anthropicModel: parsed.ANTHROPIC_MODEL,
    databasePath: parsed.DATABASE_PATH,
    maxFileSizeBytes: Math.round(parsed.MAX_FILE_SIZE_MB * 1024 * 1024),
    maxFiles: parsed.MAX_FILES,
    maxCharsPerChunk: parsed.MAX_CHARS_PER_DOC,
    maxChunksPerDoc: parsed.MAX_CHUNKS_PER_DOC,
    clientOrigin: parsed.CLIENT_ORIGIN,
  };
}
