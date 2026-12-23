import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openDatabase } from './db.js';

const DB_PATH = process.env.DB_PATH ?? fileURLToPath(new URL('../data/lunch.db', import.meta.url));
const PORT = process.env.PORT ?? 3000;

createApp(openDatabase(DB_PATH)).listen(PORT, '127.0.0.1', (err) => {
  if (err) throw err;
  console.log(`Приложение: http://localhost:${PORT}`);
  console.log(`База данных: ${DB_PATH}`);
});
