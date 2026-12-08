# Poker Arena — Project Rules (AGENTS.md)

## Goal
Build a Heads-Up No-Limit Texas Hold'em arena pitting OpenAI (GPT-6.2 Astra) against Google (Gemini 4 Neon).
Phase 1 uses Direct API adapters. Phase 2 will plug in external agents (Codex CLI & Gemini Agent) over MCP without changing the Dealer Engine or Spectator UI.

## Non-Negotiable Architecture Rules
1. **Decoupled Player Interface:** The Dealer Engine MUST only interact with players through `Player.decide(obs: PlayerObservation): Promise<PlayerAction>`. Never couple engine logic to OpenAI or Gemini SDKs.
2. **Engine as Source of Truth:** All shuffling (Fisher-Yates), blinds, side-pots, legal bet validation, and showdown evaluation (`pokersolver`) happen strictly inside `src/engine/`. Models never evaluate hands or track chips.
3. **Hidden-Info Isolation:** Each player receives ONLY public state, their own hole cards, opponent's public `table_talk`, and their own persistent `scratchpad`. Never leak opponent hole cards or `private_thought`.
4. **Strict Validation & Fallback:** Validate every returned action against `legalActions` and raise bounds. On invalid JSON or illegal move, retry once with the exact error message. On second failure, auto-`check` if legal, otherwise auto-`fold`.
5. **Match Dynamics:** Start at 1,000 chips each, 10/20 blinds, doubling every 10 hands. Keep a rolling log of the last 10 showdowns plus a persistent per-player `scratchpad` string for opponent modeling.

## Tech Stack
- **Backend:** TypeScript, Node.js, `pokersolver`, `openai`, `@google/genai`, `ws`, `dotenv`
- **Spectator UI:** Vite + React + Tailwind (dark-mode poker table, God Mode showing both hole cards, chip stacks, live private thought streams, and public table talk)
- **Config:** Read API keys, model IDs (`OPENAI_MODEL`, `GEMINI_MODEL`), and `OPENAI_REASONING_EFFORT` from `.env` (provide `.env.example`, never hardcode keys).

