const { normalizeName, tokenSortKey } = require('../../src/common/normalize/name');

describe('normalizeName', () => {
  it.each([
    ['Sean OBrien', 'sean obrien'],
    ["Sean O'Brien", 'sean obrien'],
    ['Anna-Lena Schmidt', 'anna lena schmidt'],
    ['Thomas Müller', 'thomas muller'],
    ['Pieter van der Berg', 'pieter van der berg'],
    ['  María   López  ', 'maria lopez'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeName(input)).toBe(expected);
  });
});

describe('tokenSortKey', () => {
  it('sorts tokens so word order does not matter', () => {
    expect(tokenSortKey('Pieter Van Der Berg')).toBe('berg der pieter van');
    expect(tokenSortKey('Berg, Pieter van der')).toBe(tokenSortKey('Pieter Van Der Berg'));
  });

  it("gives O'Brien and OBrien the same key", () => {
    expect(tokenSortKey("Sean O'Brien")).toBe(tokenSortKey('Sean OBrien'));
  });

  it('is empty for names without letters or digits', () => {
    expect(tokenSortKey("'-'")).toBe('');
  });
});
