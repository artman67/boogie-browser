import { describe, expect, it } from 'vitest';
import { parseNote, sameClue, suggest } from './clues';

describe('parseNote', () => {
  it('reads "Label: value" lines, through HTML, and leaves prose, links and times alone', () => {
    const note = [
      'Client: Acme',
      'Shot by Sam on a grey day.',
      'https://example.com/a',
      'At 10:30 in the studio',
      'Point of contact: Alex',
    ].join('\n');
    expect(parseNote(note)).toEqual([
      { label: 'Client', value: 'Acme' },
      { label: 'Point of contact', value: 'Alex' },
    ]);
    expect(parseNote('<div>Location: Lisbon</div><div><br></div>')).toEqual([
      { label: 'Location', value: 'Lisbon' },
    ]);
  });
});

describe('sameClue', () => {
  it('matches the whole fact, never a longer name or a sentence that mentions it', () => {
    const clue = { label: 'Client', value: 'Acme' };
    const notes = [
      'Client: Acme',
      'Location: Lisbon\nclient: ACME',
      'Client: Acme Holdings',
      'Location: Acme',
      'we lost Acme as a client',
    ];
    expect(notes.map((n) => sameClue(n, clue))).toEqual([true, true, false, false, false]);
  });
});

describe('suggest', () => {
  const clues = [
    { label: 'Client', value: 'Acme' },
    { label: 'Location', value: 'Lisbon, Portugal' },
  ];
  const folders = [
    { id: 'F1', name: 'Acme projects' },
    { id: 'F2', name: 'Acme-ish' }, // words split at the dash, so it names Acme too
    { id: 'F3', name: 'Anatomy' },
  ];

  it('suggests tags and folders a clue names, whole words only, best match first', () => {
    const got = suggest(clues, ['Acme projects', 'Lisbon', 'Acm', 'Acme'], folders, {
      tags: [],
      folders: [],
    });
    expect(got.map((s) => `${s.kind}:${s.name}`)).toEqual([
      'tag:Acme', // exact
      'tag:Lisbon', // the value "Lisbon, Portugal" contains the tag name
      'folder:Acme-ish',
      'tag:Acme projects',
    ]);
    expect(got[1].clue.label).toBe('Location');
  });

  it('skips what the item already has', () => {
    const got = suggest(clues, ['Acme projects'], folders.slice(0, 1), {
      tags: ['Acme projects'],
      folders: ['F1'],
    });
    expect(got).toEqual([]);
  });
});
