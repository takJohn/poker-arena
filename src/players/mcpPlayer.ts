import type { Player, PlayerAction, PlayerId, PlayerObservation } from '../engine/types.js';

export interface MCPPlayerConfig {
  id: PlayerId;
  name: string;
  /** Command or endpoint to spawn/connect to the Phase 2 MCP server (e.g. Codex CLI / Gemini Agent). */
  transport: 'stdio' | 'sse';
  command?: string;
  args?: string[];
  serverUrl?: string;
  toolName?: string;
}

/**
 * Phase 2 Stub: External Agent Player over Model Context Protocol (MCP).
 *
 * Planned Phase 2 integration:
 * - Connects to Codex CLI or Gemini Agent via MCP (stdio or SSE).
 * - Exposes the sanitized `PlayerObservation` via an MCP tool/prompt call (`poker_decide`).
 * - Returns a validated `PlayerAction` back to `DealerEngine` without changing any engine or UI code.
 */
export class MCPPlayer implements Player {
  public readonly id: PlayerId;
  public readonly name: string;
  public readonly config: MCPPlayerConfig;

  constructor(config: MCPPlayerConfig) {
    this.id = config.id;
    this.name = config.name;
    this.config = config;
  }

  public async decide(_obs: PlayerObservation): Promise<PlayerAction> {
    throw new Error(
      `MCPPlayer (${this.name}) is a Phase 2 stub and not yet connected to an MCP transport (${this.config.transport}).`
    );
  }
}
