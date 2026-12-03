import express, { type NextFunction, type Request, type Response } from 'express';
import { RuleError, parseInstant } from './domain/rules.js';
import { Service } from './service.js';

function int(v: unknown, field: string): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw new RuleError('invalid_input', `${field} invalide`, 400);
  return n;
}

/** Identification simplifiée (hors périmètre : authentification) : en-tête X-User-Id. */
export function createApp(svc: Service) {
  const app = express();
  app.use(express.json());
  const uid = (req: Request) => int(req.header('x-user-id'), 'X-User-Id');

  app.get('/api/users', (_req, res) => res.json(svc.listUsers()));
  app.get('/api/me', (req, res) => res.json(svc.me(uid(req))));
  app.get('/api/resources', (_req, res) => res.json(svc.listResources()));
  app.get('/api/resources/:id/busy', (req, res) => {
    const q = req.query;
    res.json(svc.busySlots(uid(req), int(req.params.id, 'id'), parseInstant(q.from, 'from'), parseInstant(q.to, 'to')));
  });
  app.post('/api/resources', (req, res) => res.status(201).json(svc.createResource(uid(req), req.body ?? {})));
  app.get('/api/reservations', (req, res) => res.json(svc.listReservations(uid(req))));
  app.get('/api/reservations/export.csv', (req, res) => {
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="reservations.csv"').send(svc.exportCsv(uid(req)));
  });
  app.post('/api/reservations', (req, res) => {
    const b = req.body ?? {};
    const r = svc.request(uid(req), int(b.resourceId, 'resourceId'), parseInstant(b.start, 'start'), parseInstant(b.end, 'end'));
    res.status(201).json(r);
  });
  app.post('/api/reservations/:id/approve', (req, res) => res.json(svc.approve(uid(req), int(req.params.id, 'id'))));
  app.post('/api/reservations/:id/reject', (req, res) =>
    res.json(svc.reject(uid(req), int(req.params.id, 'id'), typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 200) : undefined)));
  app.post('/api/reservations/:id/cancel', (req, res) => res.json(svc.cancel(uid(req), int(req.params.id, 'id'))));
  app.get('/api/history', (req, res) => res.json(svc.history(uid(req))));
  app.put('/api/users/:id/role', (req, res) => {
    res.json(svc.setUserRole(uid(req), int(req.params.id, 'id'), req.body?.role));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RuleError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'invalid_json', message: 'JSON invalide' });
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'Erreur interne' });
  });
  return app;
}
