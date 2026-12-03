import { createApp } from './app.js';
import { openDb, seed } from './db.js';
import { Service } from './service.js';

const db = openDb(process.env.DB_PATH ?? 'reservations.db');
seed(db);
const port = Number(process.env.PORT ?? 3001);
createApp(new Service(db)).listen(port, () => console.log(`API sur http://localhost:${port}`));
