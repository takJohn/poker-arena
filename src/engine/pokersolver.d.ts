declare module 'pokersolver' {
  export interface SolvedHand {
    name: string;
    descr: string;
    rank: number;
    cards: Array<{ value: string; suit: string; rank: number; toString(): string }>;
    toString(): string;
  }

  export const Hand: {
    solve(cards: string[], game?: string, canWild?: boolean): SolvedHand;
    winners(hands: SolvedHand[]): SolvedHand[];
  };

  export default { Hand };
}
