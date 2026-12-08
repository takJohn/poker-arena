import type { Card, Rank, Suit } from './types.js';

export const RANKS: readonly Rank[] = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'T',
  'J',
  'Q',
  'K',
  'A',
];

export const SUITS: readonly Suit[] = ['s', 'h', 'd', 'c'];

/** Creates a fresh, ordered 52-card standard deck. */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push(`${rank}${suit}`);
    }
  }
  return deck;
}

/**
 * Unbiased Fisher-Yates shuffle returning a new shuffled array.
 * Accepts an optional deterministic PRNG for reproducible unit tests.
 */
export function shuffleDeck(cards: readonly Card[], rng: () => number = Math.random): Card[] {
  const shuffled = [...cards];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  return shuffled;
}

export class Deck {
  private cards: Card[];
  private cursor = 0;

  constructor(rng: () => number = Math.random) {
    this.cards = shuffleDeck(createDeck(), rng);
  }

  /** Draws `count` cards from the top of the deck. */
  draw(count: number): Card[] {
    if (count < 0 || !Number.isInteger(count)) {
      throw new Error(`Invalid draw count: ${count}`);
    }
    if (this.cursor + count > this.cards.length) {
      throw new Error(
        `Deck exhausted: requested ${count} cards, only ${this.remaining} remaining`
      );
    }
    const drawn = this.cards.slice(this.cursor, this.cursor + count);
    this.cursor += count;
    return drawn;
  }

  drawOne(): Card {
    return this.draw(1)[0];
  }

  get remaining(): number {
    return this.cards.length - this.cursor;
  }
}
