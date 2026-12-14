const { levenshtein, similarityScore } = require('../../src/modules/pipeline/similarity');

describe('similarity', () => {
  it('computes the Levenshtein distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
  });

  it('scores identical strings 100 and disjoint strings 0', () => {
    expect(similarityScore('abc', 'abc')).toBe(100);
    expect(similarityScore('abc', 'xyz')).toBe(0);
    expect(similarityScore('', '')).toBe(100);
  });
});
