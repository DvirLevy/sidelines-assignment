/**
 * Levenshtein edit distance between two strings.
 * @param {string} a First string.
 * @param {string} b Second string.
 * @returns {number}
 */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Similarity ratio times 100: `(1 - distance / longest length) * 100`; two empty strings score 100.
 * @param {string} a First string.
 * @param {string} b Second string.
 * @returns {number} A score from 0 to 100.
 */
function similarityScore(a, b) {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 100;
  return (1 - levenshtein(a, b) / longest) * 100;
}

module.exports = { levenshtein, similarityScore };
