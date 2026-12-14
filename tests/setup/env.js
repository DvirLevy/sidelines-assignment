const { config } = require('dotenv');

config({ path: '.env.dev', quiet: true });

process.env.APP_ENV = 'dev';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
