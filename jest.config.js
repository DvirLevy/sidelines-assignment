const base = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setup/env.js'],
};

module.exports = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/tests/unit/**/*.test.js'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/tests/integration/**/*.test.js'],
      globalSetup: '<rootDir>/tests/setup/global-setup.js',
      testTimeout: 20000,
    },
  ],
};
