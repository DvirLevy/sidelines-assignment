const { mkdirSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { buildOpenApiDocument } = require('../src/common/openapi/build-document');

const OUTPUT_PATH = resolve(__dirname, '../docs/openapi.json');

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
