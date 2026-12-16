import { describe, expect, it } from 'vitest';
import type { Resource } from '../src/api';
import { autoConfirmedNames, joinFr } from '../src/resources';

const res = (id: number, name: string, requires_validation: number, active = 1): Resource =>
  ({ id, name, kind: 'room', requires_validation, teacher_only: 0, active });

describe('autoConfirmedNames', () => {
  it('garde les ressources confirmées sans validation, par ordre alphabétique', () => {
    const list = [res(1, 'Vidéoprojecteur', 0), res(2, 'Amphi 1', 1), res(3, 'Salle A101', 0)];
    expect(autoConfirmedNames(list)).toEqual(['Salle A101', 'Vidéoprojecteur']);
  });
  it('ignore les ressources désactivées', () => {
    expect(autoConfirmedNames([res(1, 'Salle A101', 0), res(2, 'Salle B204', 0, 0)])).toEqual(['Salle A101']);
  });
  it('aucune ressource sans validation : liste vide', () => {
    expect(autoConfirmedNames([res(1, 'Amphi 1', 1)])).toEqual([]);
    expect(autoConfirmedNames([])).toEqual([]);
  });
  it('tri à la française : accents et majuscules ne déplacent pas un nom', () => {
    const list = [res(1, 'salle C', 0), res(2, 'Éclairage', 0), res(3, 'Amphi', 0)];
    expect(autoConfirmedNames(list)).toEqual(['Amphi', 'Éclairage', 'salle C']);
  });
});

describe('joinFr', () => {
  it('zéro, un, deux, trois éléments', () => {
    expect(joinFr([])).toBe('');
    expect(joinFr(['A'])).toBe('A');
    expect(joinFr(['A', 'B'])).toBe('A et B');
    expect(joinFr(['A', 'B', 'C'])).toBe('A, B et C');
  });
});
