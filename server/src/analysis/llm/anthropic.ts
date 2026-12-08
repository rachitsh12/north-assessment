import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { DocumentExtractionSchema, SynthesisSchema, type DocumentExtraction, type Synthesis } from '../schemas.js';
import type { ExtractFactsInput, LLMProvider, SynthesisInput } from './provider.js';
import { EXTRACTION_SYSTEM, SYNTHESIS_SYSTEM, extractionUserPrompt, synthesisUserPrompt } from './prompts.js';
import { AppError } from '../../errors.js';

type Effort = 'low' | 'medium' | 'high';

/**
 * Claude-backed provider. Uses structured outputs (output_config.format with a
 * Zod schema) so responses are guaranteed to match the schema, then re-validates
 * with Zod. Server-side fallbacks re-run a refused request on a fallback model.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name: string;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
    this.name = `anthropic:${model}`;
  }

  extractFacts(input: ExtractFactsInput): Promise<DocumentExtraction> {
    return this.call(DocumentExtractionSchema, EXTRACTION_SYSTEM, extractionUserPrompt(input), 'medium');
  }

  synthesize(input: SynthesisInput): Promise<Synthesis> {
    return this.call(SynthesisSchema, SYNTHESIS_SYSTEM, synthesisUserPrompt(input), 'high');
  }

  private async call<S extends z.ZodType>(schema: S, system: string, user: string, effort: Effort): Promise<z.infer<S>> {
    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16_000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { format: betaZodOutputFormat(schema), effort },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });

      if (response.stop_reason === 'refusal') {
        throw new AppError(502, 'LLM_REFUSAL', 'The AI model declined to analyse this content.');
      }
      if (response.stop_reason === 'max_tokens') {
        throw new AppError(502, 'LLM_TRUNCATED', 'The AI response was cut off (too much content). Try fewer or smaller documents.');
      }
      if (response.parsed_output == null) {
        throw new AppError(502, 'LLM_INVALID_OUTPUT', 'The AI response did not match the expected structure.');
      }
      // Defence in depth: validate again with Zod even though output is schema-constrained.
      return schema.parse(response.parsed_output);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Anthropic.AuthenticationError) {
        throw new AppError(502, 'LLM_AUTH', 'AI provider authentication failed. Check ANTHROPIC_API_KEY.');
      }
      if (err instanceof Anthropic.RateLimitError) {
        throw new AppError(503, 'LLM_RATE_LIMITED', 'AI provider rate limit reached. Please retry shortly.');
      }
      if (err instanceof Anthropic.APIError) {
        throw new AppError(502, 'LLM_ERROR', `AI provider error (${err.status ?? 'network'}).`);
      }
      throw err;
    }
  }
}
