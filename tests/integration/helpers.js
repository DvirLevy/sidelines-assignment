const request = require('supertest');
const { createApp } = require('../../src/app');
const { createContainer } = require('../../src/container');

function createCountingService({ delayMs = 50, fail = false } = {}) {
  const service = {
    calls: 0,
    async generateRandomNumber() {
      service.calls += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (fail) throw new Error('boom');
      return Math.floor(Math.random() * 1e9);
    },
  };
  return service;
}

function createTestApp(overrides) {
  const container = createContainer(overrides);
  return { container, agent: request(createApp(container)) };
}

module.exports = { createCountingService, createTestApp };
