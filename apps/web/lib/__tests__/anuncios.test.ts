import { describe, expect, it } from 'vitest';

import { conclusiones, lunesDe, resumirSemanas, ultimasSemanas } from '../anuncios';

const TZ = 'America/Lima';

describe('anuncios', () => {
  it('lunes de la semana en hora de Lima', () => {
    // Jueves 3/12/2026 03:00 UTC = miércoles 2/12 22:00 en Lima → lunes 30/11.
    expect(lunesDe(new Date('2026-12-03T03:00:00Z'), TZ)).toBe('2026-11-30');
    expect(ultimasSemanas(2, new Date('2026-12-03T15:00:00Z'), TZ)).toEqual(['2026-11-30', '2026-11-23']);
  });

  it('cuenta clientes nuevos por origen, ventas y costos', () => {
    const [r] = resumirSemanas(
      ['2026-11-23'],
      [
        { semana: '2026-11-23', gasto_meta_cents: 19100, unirme: 658, miembros_grupo_anuncio: 600, miembros_otros: 10000 },
        { semana: '2026-11-16', gasto_meta_cents: 15400, unirme: 529, miembros_grupo_anuncio: 100, miembros_otros: 10000 },
      ],
      [
        { customer_id: 'a', created_at: '2026-11-24T15:00:00Z', origen: 'anuncio' },
        { customer_id: 'b', created_at: '2026-11-25T15:00:00Z', origen: null },
        { customer_id: 'b', created_at: '2026-11-26T15:00:00Z', origen: 'grupo' },
        { customer_id: 'c', created_at: '2026-11-10T15:00:00Z', origen: null }, // cliente viejo
        { customer_id: 'c', created_at: '2026-11-26T15:00:00Z', origen: 'anuncio' },
      ],
      [{ sold_at: '2026-11-24T20:00:00Z', cents: 38200 }],
      TZ,
    );
    expect(r!.clientesNuevos).toBe(2);
    expect(r!.porOrigen.anuncio).toBe(1);
    expect(r!.porOrigen.grupo).toBe(1);
    expect(r!.crecieronGrupos).toBe(500);
    expect(r!.costoPorClienteCents).toBe(9550);
    expect(r!.costoPorClienteAnuncioCents).toBe(19100);
    expect(r!.vuelvenPorSol).toBe(2);
    expect(conclusiones(r!)[0]).toContain('S/2');
  });

  it('sin gasto anotado pide anotarlo', () => {
    const [r] = resumirSemanas(['2026-11-30'], [], [], [], TZ);
    expect(conclusiones(r!)).toEqual(['📝 Anota el gasto de esta semana para saber cuánto te cuesta cada cliente.']);
  });
});
