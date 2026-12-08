import OpenAI from 'openai';
import { ACTION_JSON_SCHEMA, BaseLLMPlayer, type ChatMessage, type ModelResponse } from './base.js';
import type { PlayerId } from '../engine/types.js';

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface OpenAIPlayerConfig {
  id: PlayerId;
  name?: string;
  apiKey?: string;
  model?: string;
  reasoningEffort?: ReasoningEffort;
}

export class OpenAIPlayer extends BaseLLMPlayer {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly reasoningEffort?: ReasoningEffort;

  constructor(config: OpenAIPlayerConfig) {
    const model = config.model ?? process.env.OPENAI_MODEL ?? 'gpt-6.2-astra';
    super(config.id, config.name ?? `GPT-6.2 Astra (${model})`);

    const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('Missing OPENAI_API_KEY in environment or config.');
    }

    this.client = new OpenAI({ apiKey });
    this.model = model;

    const envEffort = process.env.OPENAI_REASONING_EFFORT as ReasoningEffort | undefined;
    this.reasoningEffort = config.reasoningEffort ?? envEffort;
  }

  protected async invokeModel(messages: ChatMessage[]): Promise<ModelResponse> {
    const requestParams: Record<string, unknown> = {
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'poker_action',
          strict: true,
          schema: ACTION_JSON_SCHEMA,
        },
      },
    };

    if (this.reasoningEffort) {
      requestParams.reasoning_effort = this.reasoningEffort;
    }

    const completion = await this.client.chat.completions.create(
      requestParams as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming
    );

    const rawText = completion.choices[0]?.message?.content ?? '';
    const usage = completion.usage;

    return {
      rawText,
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens ?? 0,
            completionTokens: usage.completion_tokens ?? 0,
            reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
            totalTokens: usage.total_tokens ?? 0,
          }
        : undefined,
    };
  }
}
