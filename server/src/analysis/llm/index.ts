import type { AppConfig } from '../../config.js';
import type { LLMProvider } from './provider.js';
import { AnthropicProvider } from './anthropic.js';
import { MockProvider } from './mock.js';

/** Uses Claude when an API key is configured, otherwise the deterministic mock. */
export function createProvider(config: AppConfig): LLMProvider {
  return config.anthropicApiKey
    ? new AnthropicProvider(config.anthropicApiKey, config.anthropicModel)
    : new MockProvider();
}
