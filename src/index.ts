#!/usr/bin/env node
import minimist from 'minimist';
import { config } from './config.js';
import { startHttp } from './transports/http.js';
import { startStdio } from './transports/stdio.js';

async function main(): Promise<void> {
  const argv = minimist(process.argv.slice(2));
  const apiBaseUrl =
    typeof argv['base-url'] === 'string' && argv['base-url'] ? argv['base-url'] : config.apiBaseUrl;

  if (Boolean(argv.http) || config.transport === 'http')
    await startHttp({
      port: argv.port === undefined ? config.port : Number(argv.port),
      host: typeof argv.host === 'string' ? argv.host : config.host,
      apiBaseUrl,
    });
  else await startStdio({ apiBaseUrl });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
