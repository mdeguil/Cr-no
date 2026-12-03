import express, { type NextFunction, type Request, type Response } from 'express';
import { type AuthConfig, signToken, TOKEN_TTL_SECONDS, verifyToken } from './auth.js';
import { RuleError, parseInstant } from './domain/rules.js';
import { Service } from './service.js';

function int(v: unknown, field: string): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw new RuleError('invalid_input', `${field} invalide`, 400);
  return n;
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/**
 * Authentification par jeton JWT (en-tête « Authorization: Bearer <jeton> »). Seule la connexion est publique.
 * Le middleware établit QUI appelle ; ce que cette personne a le droit de faire (son rôle) reste vérifié par le service.
 */
export function createApp(svc: Service, auth: AuthConfig) {
  const app = express();
  app.use(express.json({ limit: '10kb' }));

  app.post('/api/auth/login', async (req, res) => {
    const login = str(req.body?.login, 100);
    const password = str(req.body?.password, 200);
    if (!login || !password) throw new RuleError('invalid_input', 'Identifiant et mot de passe requis', 400);
    const user = svc.authenticate(login, password);
    // Même message que l'identifiant soit inconnu ou le mot de passe faux : on ne révèle pas quels comptes existent.
    if (!user) throw new RuleError('invalid_credentials', 'Identifiant ou mot de passe incorrect', 401);
    res.json({ token: await signToken(user.id, auth), user, expiresIn: auth.ttlSeconds ?? TOKEN_TTL_SECONDS });
  });

  // Toutes les autres routes /api exigent un jeton valide.
  app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
    const m = /^Bearer (\S+)$/.exec(req.header('authorization') ?? '');
    const id = m ? await verifyToken(m[1]!, auth) : null;
    if (id === null) throw new RuleError('unauthenticated', 'Session absente ou expirée : reconnectez-vous', 401);
    res.locals.userId = svc.getUser(id).id; // compte supprimé depuis l'émission du jeton : 401 aussi
    next();
  });
  const uid = (res: Response) => res.locals.userId as number;

  app.get('/api/users', (_req, res) => res.json(svc.listUsers(uid(res))));
  app.get('/api/me', (_req, res) => res.json(svc.me(uid(res))));
  app.get('/api/resources', (_req, res) => res.json(svc.listResources()));
  app.get('/api/resources/:id/busy', (req, res) => {
    const q = req.query;
    res.json(svc.busySlots(uid(res), int(req.params.id, 'id'), parseInstant(q.from, 'from'), parseInstant(q.to, 'to')));
  });
  app.post('/api/resources', (req, res) => res.status(201).json(svc.createResource(uid(res), req.body ?? {})));
  app.get('/api/reservations', (_req, res) => res.json(svc.listReservations(uid(res))));
  app.get('/api/reservations/export.csv', (_req, res) => {
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="reservations.csv"').send(svc.exportCsv(uid(res)));
  });
  app.post('/api/reservations', (req, res) => {
    const b = req.body ?? {};
    const r = svc.request(uid(res), int(b.resourceId, 'resourceId'), parseInstant(b.start, 'start'), parseInstant(b.end, 'end'));
    res.status(201).json(r);
  });
  app.post('/api/reservations/:id/approve', (req, res) => res.json(svc.approve(uid(res), int(req.params.id, 'id'))));
  app.post('/api/reservations/:id/reject', (req, res) =>
    res.json(svc.reject(uid(res), int(req.params.id, 'id'), typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 200) : undefined)));
  app.post('/api/reservations/:id/cancel', (req, res) => res.json(svc.cancel(uid(res), int(req.params.id, 'id'))));
  app.get('/api/history', (_req, res) => res.json(svc.history(uid(res))));
  app.put('/api/users/:id/role', (req, res) => {
    res.json(svc.setUserRole(uid(res), int(req.params.id, 'id'), req.body?.role));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RuleError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'invalid_json', message: 'JSON invalide' });
    if (err instanceof Error && 'type' in err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'too_large', message: 'Requête trop volumineuse' });
    }
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'Erreur interne' });
  });
  return app;
}
