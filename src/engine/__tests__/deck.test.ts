import { describe, expect, it } from 'vitest';
import { createDeck, Deck, shuffleDeck } from '../deck.js';

describe('Deck & Fisher-Yates Shuffle', () => {
  it('creates a standard 52-card deck with no duplicates', () => {
    const cards = createDeck();
    expect(cards).toHaveLength(52);
    expect(new Set(cards).size).toBe(52);
  });

  it('Fisher-Yates shuffle preserves all 52 unique cards', () => {
    const original = createDeck();
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const shuffled = shuffleDeck(original, rng);
    expect(shuffled).toHaveLength(52);
    expect(new Set(shuffled).size).toBe(52);
    expect(shuffled).not.toEqual(original);
  });

  it('draws cards sequentially and throws when exhausted', () => {
    const deck = new Deck();
    expect(deck.remaining).toBe(52);
    const drawn = deck.draw(50);
    expect(drawn).toHaveLength(50);
    expect(deck.remaining).toBe(2);
    expect(() => deck.draw(3)).toThrow(/exhausted/i);
  });
});
