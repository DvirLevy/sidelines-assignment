const { config } = require('dotenv');
const { parseEnv } = require('./env.schema');

config({ path: `.env.${process.env.APP_ENV ?? 'dev'}`, quiet: true });

const env = parseEnv(process.env);

module.exports = { env };
