import { describe, expect, it } from 'vitest';
import { match, rank, words } from './match';

const names = (query: string, list: string[]) =>
  rank(query, list, (label) => ({ label })).map((r) => r.item);

describe('match', () => {
  it('splits words at punctuation, humps and digits, folding case and accents', () => {
    expect(words('DraperyDrawing_08Hartley Côté').map((w) => w.text)).toEqual([
      'drapery',
      'drawing',
      '08',
      'hartley',
      'cote',
    ]);
  });

  it('never matches letters scattered across a name', () => {
    expect(names('horse', ['Horse studies', 'Hors d’oeuvre sketches', 'House of Orsay'])).toEqual([
      'Horse studies',
    ]);
    expect(names('mki', ['Mockup iPhone', 'Mi Kitchen'])).toEqual([]);
  });

  it('ranks a whole word over a word start over initials over the inside of a word', () => {
    expect(
      names('hart', ['Hartley', 'Sam Lee Hartley', 'Hart', 'notes-hartsketch']).slice(0, 2),
    ).toEqual(['Hart', 'Hartley']);
    expect(names('slh', ['Sam Lee Hartley', 'Slh notes'])).toEqual([
      'Slh notes',
      'Sam Lee Hartley',
    ]);
    expect(names('hartley', ['hartleynotes', 'Hartley drawings'])).toEqual([
      'Hartley drawings',
      'hartleynotes',
    ]);
    // A word start may run into the next word ("iph" for "iPhone").
    expect(match('iph', 'Mockup iPhone')?.positions).toEqual([7, 8, 9]);
  });

  it('lets typed words match the folders above, but one must match the name itself', () => {
    const parents = ['References', 'Sam Lee Hartley'];
    expect(match('hartley drawing', 'Drawing', { parents })).not.toBeNull();
    expect(match('hartley', 'Drawing', { parents })).toBeNull();
  });

  it('allows one typo only when nothing matches without one', () => {
    expect(names('lanturn', ['Lantern', 'Lantana'])).toEqual(['Lantern']);
    expect(rank('lanturn', ['Lantern'], (label) => ({ label }))[0].hit.close).toBe(true);
    expect(names('hands', ['Hands', 'Hans Weber'])).toEqual(['Hands']);
  });
});
