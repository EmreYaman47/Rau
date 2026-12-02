import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openLibrary } from './db.js';

const defaultDatabase = fileURLToPath(new URL('./data/library.sqlite', import.meta.url));
const db = openLibrary(process.env.CAMPUS_LIBRARY_DB || defaultDatabase);
const port = Number(process.env.CAMPUS_LIBRARY_PORT || 3000);
const server = createApp(db).listen(port, '127.0.0.1', () => {
  console.log(`Campus Library is running at http://127.0.0.1:${server.address().port}`);
});

server.once('error', (error) => {
  console.error(error.message);
  db.close();
  process.exitCode = 1;
});

function shutdown() {
  server.close(() => db.close());
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
