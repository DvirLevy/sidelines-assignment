/**
 * Normalizes a person name: accents stripped, lowercase, apostrophes removed, any other
 * non-alphanumeric run becomes one space.
 * @param {string} name Raw name.
 * @returns {string}
 */
function normalizeName(name) {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Normalizes a name and sorts its tokens, so word order does not matter.
 * @param {string} name Raw name.
 * @returns {string} The key used to store and compare names.
 */
function tokenSortKey(name) {
  return normalizeName(name).split(' ').filter(Boolean).sort().join(' ');
}

module.exports = { normalizeName, tokenSortKey };
