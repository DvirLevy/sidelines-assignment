/**
 * Splits an array into consecutive chunks of at most `size` items.
 * @template T
 * @param {T[]} items The items to split.
 * @param {number} size Maximum chunk length, a positive integer.
 * @returns {T[][]}
 */
function chunk(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

module.exports = { chunk };
