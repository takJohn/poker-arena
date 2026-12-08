# Poker Arena — Heads-Up No-Limit Texas Hold'em

A Heads-Up No-Limit Texas Hold'em arena pitting **OpenAI (GPT-6.2 Astra)** against **Google (Gemini 4 Neon)**, complete with a deterministic Dealer Engine, hidden-info isolation, live WebSocket streaming, and a dark-mode **God-Mode Spectator UI**.

Phase 1 uses Direct API adapters (`openai` and `@google/genai`). The engine and UI are strictly decoupled from model SDKs so Phase 2 can plug in external agents (Codex CLI & Gemini Agent) over MCP without touching the Dealer Engine or Spectator UI.

---

## Features

- **Engine as Source of Truth (`src/engine/`):**
  - Unbiased Fisher-Yates deck shuffling (`deck.ts`)
  - Full Heads-Up NLHE rules (`dealer.ts`): `BTN/SB` acts first preflop, `BB` acts first postflop, rotating dealer button, short-stack all-ins, uncalled excess / side-pot refunds, and `pokersolver` showdown & split-pot evaluation
  - Escalating blinds: starts at `1,000` chips each with `10/20` blinds, doubling every 10 hands
- **Strict Hidden-Info Isolation:**
  - Every `Player.decide(obs)` call receives only public table state, the player's own hole cards, opponent's public `table_talk`, the rolling last 10 showdowns, and the player's own persistent `scratchpad`
  - Opponent hole cards, `private_thought`, and opponent `scratchpad` are never leaked
- **Validation, 1-Retry & Fallback (`src/engine/validator.ts`, `src/players/base.ts`):**
  - Every model response is parsed as structured JSON and validated against legal actions and raise bounds (`[minRaiseTo, maxRaiseTo]`)
  - Invalid JSON or illegal moves trigger 1 retry with the exact error message; a second failure automatically falls back to `check` (if legal) or `fold`
- **God-Mode Spectator UI (`ui/`):**
  - Built with Vite, React, TypeScript, and Tailwind CSS
  - Displays both players' hole cards, community cards, pot, chip stacks, dealer/blind badges, Pause/Resume controls, Showdown History drawer, and a live split-screen of each model's `private_thought`, `table_talk`, `scratchpad`, and token usage
- **CLI Match Runner & Token Accounting (`src/index.ts`, `src/server/wsServer.ts`):**
  - Broadcasts live events over WebSockets with instant snapshot hydration for newly connected/refreshed browser tabs
  - Logs per-hand and match-total token usage (prompt, completion, and reasoning tokens)

---

## Project Structure

```text
PokerArena/
├── AGENTS.md                   # Non-negotiable architecture rules
├── .env.example                # Environment variable template
├── src/
│   ├── index.ts                # CLI runner (--mode=demo | --mode=live)
│   ├── engine/
│   │   ├── types.ts            # Domain types, Player interface, ArenaEvent union
│   │   ├── deck.ts             # 52-card deck & Fisher-Yates shuffle
│   │   ├── validator.ts        # Strict legal-action & raise-bound validator
│   │   ├── dealer.ts           # Heads-Up NLHE state machine + pokersolver
│   │   └── __tests__/          # Unit tests (deck, validator, dealer)
│   ├── players/
│   │   ├── base.ts             # Shared system prompt, JSON schema, 1-retry & fallback
│   │   ├── openaiPlayer.ts     # OpenAI SDK adapter (structured JSON + reasoning effort)
│   │   ├── geminiPlayer.ts     # @google/genai SDK adapter (structured JSON)
│   │   ├── mockPlayer.ts       # Heuristic bot for offline demo mode
│   │   ├── mcpPlayer.ts        # Phase 2 MCP agent stub
│   │   └── __tests__/          # Retry & fallback unit tests
│   └── server/
│       └── wsServer.ts         # God-Mode WebSocket broadcaster + snapshot hydration
└── ui/                         # Vite + React + Tailwind Spectator UI
```

---

## Quick Start

### 1. Install Dependencies

```bash
npm install
npm --prefix ui install
```

### 2. Run in Mock Demo Mode (No API Keys Required)

Verify the full engine, WebSocket stream, and Spectator UI using built-in heuristic mock players:

```bash
# Terminal 1 — Start the demo match & WebSocket server (ws://localhost:8080)
npm run demo

# Terminal 2 — Start the Spectator UI (http://localhost:5173)
npm run ui
```

Open **http://localhost:5173** in your browser to watch the match live.

### 3. Run a Live Match (OpenAI vs. Gemini)

1. Copy `.env.example` to `.env` and add your API keys:

```bash
cp .env.example .env
```

```env
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-6.2-astra
OPENAI_REASONING_EFFORT=medium

GEMINI_API_KEY=...
GEMINI_MODEL=gemini-4-neon

WS_PORT=8080
```

2. Launch the live match and Spectator UI:

```bash
# Terminal 1 — Start a live match (optionally cap hands with --max-hands=10)
npm run start -- --max-hands=10

# Terminal 2 — Start the Spectator UI
npm run ui
```

---

## CLI Options

Both `npm run demo` and `npm run start` accept optional flags (pass after `--`):

| Flag | Default | Description |
| --- | --- | --- |
| `--mode=demo\|live` | `demo` | Select heuristic mock players or live LLM APIs |
| `--max-hands=<n>` | `500` | Maximum number of hands before ending the match |
| `--port=<port>` | `8080` (or `WS_PORT`) | WebSocket server port |
| `--delay=<ms>` | `650` (demo) / `250` (live) | Action pacing delay in milliseconds |
| `--hand-delay=<ms>` | `2000` (demo) / `1200` (live) | Pause between hands in milliseconds |
| `--exit-on-end` | `false` | Exit process immediately when the match finishes |

Example:
```bash
npm run demo -- --delay=1000 --hand-delay=2500 --max-hands=20
```

---

## Development & Testing

```bash
# Run all unit tests (Vitest)
npm test

# Typecheck backend TypeScript
npm run typecheck

# Typecheck and build the Spectator UI
npm run ui:build
```

---

## Phase 2 Roadmap

- Implement `MCPPlayer` in `src/players/mcpPlayer.ts` to connect external autonomous agents (**Codex CLI** and **Gemini Agent**) over MCP (`stdio` / `SSE`) using the existing `Player.decide(obs)` interface — requiring zero changes to `src/engine/` or `ui/`.
