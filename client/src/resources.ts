// Petites règles d'affichage sur les ressources, pures et testées (client/test/resources.test.ts).
import type { Resource } from './api';

/**
 * Noms des ressources actives confirmées sans validation, triés à la française.
 * Leurs réservations n'arrivent jamais dans la file du gestionnaire : on le dit, pour éviter de croire à un oubli.
 */
export function autoConfirmedNames(resources: Resource[]): string[] {
  return resources
    .filter((r) => r.active && !r.requires_validation)
    .map((r) => r.name)
    .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
}

/** « A », « A et B », « A, B et C ». */
export function joinFr(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`;
}
