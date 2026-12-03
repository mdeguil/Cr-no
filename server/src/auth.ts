// Authentification : mots de passe hachés (scrypt, intégré à Node) et jetons JWT signés (HS256, bibliothèque jose).
// On n'écrit pas soi-même la cryptographie : scrypt vient de node:crypto, la signature JWT de jose.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

const KEY_LENGTH = 64;

/** « scrypt$<sel hex>$<hash hex> » : un sel aléatoire par compte, donc deux mots de passe identiques ont des hash différents. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, KEY_LENGTH).toString('hex')}`;
}

/** Comparaison en temps constant : le temps de réponse ne dit pas « combien de caractères étaient bons ». */
export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  // Hash corrompu (non hexadécimal, tronqué) : refusé, sinon on comparerait deux tampons vides.
  if (expected.length !== KEY_LENGTH) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Hash factice : vérifié quand l'identifiant n'existe pas, pour que la réponse prenne le même temps (pas d'énumération des comptes). */
export const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));

export const TOKEN_TTL_SECONDS = 2 * 60 * 60;
const ISSUER = 'reservations';

/** now : horloge injectée (ms), comme pour le Service. Les tests figent l'heure au lieu de dépendre de Date.now(). */
export interface AuthConfig { secret: Uint8Array; ttlSeconds?: number; now?: () => number }

const nowSeconds = (cfg: AuthConfig) => Math.floor((cfg.now ?? Date.now)() / 1000);

/** Clé de signature : JWT_SECRET (32 caractères minimum), sinon une clé aléatoire valable jusqu'au redémarrage. */
export function loadSecret(env: string | undefined, warn: (msg: string) => void = console.warn): Uint8Array {
  if (env && env.length >= 32) return new TextEncoder().encode(env);
  if (env) throw new Error('JWT_SECRET doit faire au moins 32 caractères');
  warn('JWT_SECRET absent : clé aléatoire générée, les sessions seront perdues au redémarrage (voir .env.example).');
  return randomBytes(32);
}

/**
 * Le jeton ne contient QUE l'identifiant (sub). Le rôle est relu en base à chaque requête :
 * un changement de rôle s'applique immédiatement, sans attendre l'expiration du jeton.
 */
export function signToken(userId: number, cfg: AuthConfig): Promise<string> {
  const iat = nowSeconds(cfg);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(ISSUER)
    .setIssuedAt(iat)
    .setExpirationTime(iat + (cfg.ttlSeconds ?? TOKEN_TTL_SECONDS))
    .sign(cfg.secret);
}

/** Renvoie l'id utilisateur, ou null si le jeton est absent, mal formé, falsifié, d'un autre émetteur ou expiré. */
export async function verifyToken(token: string, cfg: AuthConfig): Promise<number | null> {
  try {
    // algorithms imposé : refuse « alg: none » et tout autre algorithme que celui attendu.
    const { payload } = await jwtVerify(token, cfg.secret, {
      algorithms: ['HS256'], issuer: ISSUER, currentDate: new Date(nowSeconds(cfg) * 1000),
    });
    const id = Number(payload.sub);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}
