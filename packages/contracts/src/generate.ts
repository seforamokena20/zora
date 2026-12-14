import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { jsonSchemas, openApiDocument } from './index.js';

const outputDirectory = resolve('dist');
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(`${outputDirectory}/openapi.json`, `${JSON.stringify(openApiDocument, null, 2)}\n`);
writeFileSync(`${outputDirectory}/json-schemas.json`, `${JSON.stringify(jsonSchemas, null, 2)}\n`);
