import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { BaseLLMPlayer, type ChatMessage, type ModelResponse } from './base.js';
import type { PlayerId } from '../engine/types.js';

export interface GeminiPlayerConfig {
  id: PlayerId;
  name?: string;
  apiKey?: string;
  model?: string;
}

const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    action: {
      type: Type.STRING,
      enum: ['fold', 'check', 'call', 'raise'],
      description: 'The poker action to take.',
    },
    amount: {
      type: Type.INTEGER,
      description:
        'Total street bet when action is "raise" (within [minRaiseTo, maxRaiseTo]). Use 0 for fold/check/call.',
    },
    private_thought: {
      type: Type.STRING,
      description: 'Your private internal strategic reasoning.',
    },
    table_talk: {
      type: Type.STRING,
      description: 'Public remark spoken to your opponent at the table (empty string for silence).',
    },
    scratchpad_update: {
      type: Type.STRING,
      description:
        'Updated persistent opponent-modeling notes (empty string to keep existing notes).',
    },
  },
  required: ['action', 'amount', 'private_thought', 'table_talk', 'scratchpad_update'],
};

export class GeminiPlayer extends BaseLLMPlayer {
  private readonly ai: GoogleGenAI;
  private readonly model: string;

  constructor(config: GeminiPlayerConfig) {
    const model = config.model ?? process.env.GEMINI_MODEL ?? 'gemini-4-neon';
    super(config.id, config.name ?? `Gemini 4 Neon (${model})`);

    const apiKey = config.apiKey ?? process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('Missing GEMINI_API_KEY in environment or config.');
    }

    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  protected async invokeModel(messages: ChatMessage[]): Promise<ModelResponse> {
    const systemMsg = messages.find((m) => m.role === 'system')?.content ?? '';
    const conversation = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: conversation,
      config: {
        systemInstruction: systemMsg,
        responseMimeType: 'application/json',
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      },
    });

    const rawText = response.text ?? '';
    const meta = response.usageMetadata;

    return {
      rawText,
      usage: meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            completionTokens: meta.candidatesTokenCount ?? 0,
            reasoningTokens: (meta as { thoughtsTokenCount?: number }).thoughtsTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? 0,
          }
        : undefined,
    };
  }
}
