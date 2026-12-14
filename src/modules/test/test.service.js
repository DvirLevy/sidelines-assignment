function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Simulates a slow computation, used to demonstrate the caching middleware. */
class TestService {
  /**
   * @param {{ delayMs?: number }} [options] Simulated processing time in milliseconds.
   */
  constructor({ delayMs = 2000 } = {}) {
    this.delayMs = delayMs;
  }

  /**
   * Waits for the configured delay and returns a random integer in 0..9999.
   * @returns {Promise<number>}
   */
  async generateRandomNumber() {
    await sleep(this.delayMs);
    return Math.floor(Math.random() * 10000);
  }
}

module.exports = { TestService };
