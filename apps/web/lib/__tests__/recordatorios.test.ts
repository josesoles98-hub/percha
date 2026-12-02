import { describe, expect, it } from 'vitest';

import {
  agruparPorPersona,
  linkRecordatorio,
  mensajeRecordatorio,
  nombreTienda,
  primerNombre,
  type FilaReserva,
} from '../recordatorios';

const fila = (x: Partial<FilaReserva>): FilaReserva => ({
  id: 'x',
  code: 'PR-000001',
  ai_tipo: 'polo',
  brand_name: 'Nike',
  size_label: 'L',
  price_cents: 5900,
  reserved_for_name: 'Eddi Amezquita',
  reserved_for_phone: null,
  reserved_deposit_cents: 2000,
  reserve_expires_at: '2026-12-06T20:47:26Z',
  ...x,
});

describe('recordatorios', () => {
  it('limpia nombres de WhatsApp', () => {
    expect(primerNombre('Beto Obando 😎⚽')).toBe('Beto');
    expect(primerNombre('💗')).toBe('');
    expect(primerNombre('"diego"')).toBe('Diego');
    expect(nombreTienda('AMERICAN VINTAGE')).toBe('American Vintage');
  });

  it('agrupa por teléfono y suma lo que falta', () => {
    const g = agruparPorPersona(
      [
        fila({ code: 'PR-000852', reserved_for_phone: '+51 945 902 838' }),
        fila({ code: 'PR-000512', price_cents: 4200, reserved_for_phone: '945902838' }),
        fila({ code: 'PR-000854', reserved_for_name: 'Kenyn', price_cents: 11700, reserved_deposit_cents: 1000 }),
      ],
      new Date('2026-12-01T12:00:00Z'),
    );
    expect(g).toHaveLength(2);
    const eddi = g.find((x) => x.prendas.length === 2)!;
    expect(eddi.totalCents).toBe(10100);
    expect(eddi.separoCents).toBe(4000);
    expect(eddi.faltaCents).toBe(6100);
    expect(linkRecordatorio(eddi, 'x')).toBe('https://wa.me/51945902838?text=x');
    expect(linkRecordatorio(g.find((x) => x.nombre === 'Kenyn')!, 'x')).toBeNull();
  });

  it('arma el aviso sin pregunta al final', () => {
    const [g] = agruparPorPersona([fila({ code: 'PR-000852' })], new Date('2026-12-01T12:00:00Z'));
    const texto = mensajeRecordatorio(g!, 'AMERICAN VINTAGE', 'S/', 'America/Lima');
    expect(texto).toBe(
      [
        'Hola Eddi 👋 Te escribimos de American Vintage. Te recordamos que tienes separada:',
        '• PR-000852 · Polo Nike talla L · S/59',
        '',
        'Total S/59 · Separaste con S/20 · Falta pagar S/39',
        '',
        'Tu reserva vence el domingo 6/12.',
      ].join('\n'),
    );
  });
});
