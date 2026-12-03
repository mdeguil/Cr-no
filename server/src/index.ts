import { createApp } from './app.js';
import { hashPassword, loadSecret } from './auth.js';
import { ensureDemoAccounts, openDb, seed } from './db.js';
import { Service } from './service.js';

// Variables locales (JWT_SECRET, SEED_DEMO…) lues depuis server/.env s'il existe. Ce fichier n'est jamais commité.
try { process.loadEnvFile(); } catch { /* pas de .env : valeurs par défaut */ }

const db = openDb(process.env.DB_PATH ?? 'reservations.db');
seed(db);
// Comptes de démonstration (TESTS.md) : uniquement sur demande EXPLICITE. Oublier la variable ne les active pas :
// un déploiement sans configuration n'a donc aucun mot de passe public.
if (process.env.SEED_DEMO === '1') ensureDemoAccounts(db, hashPassword);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL').get() as { n: number };
if (n === 0) console.warn('Aucun compte ne peut se connecter. Pour la démonstration : SEED_DEMO=1 dans server/.env (voir TESTS.md).');

const port = Number(process.env.PORT ?? 3001);
createApp(new Service(db), { secret: loadSecret(process.env.JWT_SECRET) })
  .listen(port, () => console.log(`API sur http://localhost:${port}`));
