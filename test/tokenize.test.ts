import { describe, it, expect } from 'vitest';
import { tokenize } from '../src/index.js';

const kinds = (text: string) => tokenize(text).map((t) => `${t.kind}:${t.text}`);

describe('tokenize', () => {
  it('colours a string literal as one token', () => {
    expect(kinds('await fetch("/api/data");')).toEqual([
      'keyword:await',
      'plain: fetch',
      'punct:(',
      'string:"/api/data"',
      'punct:);',
    ]);
  });

  it('only matches keywords at word boundaries', () => {
    // "constant" starts with "const" but must stay plain
    const tokens = tokenize('constant');
    expect(tokens).toEqual([{ text: 'constant', kind: 'plain' }]);
  });

  it('groups digits into one number token', () => {
    expect(kinds('expect(result).toBe(42);')).toContain('number:42');
  });

  it('merges consecutive punctuation', () => {
    const tokens = tokenize('a === b');
    expect(tokens).toContainEqual({ text: '===', kind: 'punct' });
  });

  it('keeps keywords inside strings as part of the string', () => {
    const tokens = tokenize('"const inside"');
    expect(tokens).toEqual([{ text: '"const inside"', kind: 'string' }]);
  });

  it('handles sql keywords too', () => {
    expect(kinds('SELECT * FROM users')).toEqual([
      'keyword:SELECT',
      'plain: ',
      'punct:*',
      'plain: ',
      'keyword:FROM',
      'plain: users',
    ]);
  });

  it('types get their own kind', () => {
    expect(kinds('interface Props')).toEqual(['keyword:interface', 'plain: ', 'type:Props']);
  });
});
