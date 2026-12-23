import { describe, expect, it } from 'vitest';

import {
  diasQueQuedan,
  etapaDe,
  mensajeClave,
  mensajeCobro,
  partirCodigo,
  permisoDeClave,
  type EnvioContraEntrega,
} from '../../contraentrega';
import { armarNotaBoletas, mensajeBoleta } from '../aviso-boleta';

const VISERA = '1340f427-4aa8-42b1-81f0-f1b5691c6e1a';

// Datos inventados, no son de ningún cliente real.
const ENVIO: EnvioContraEntrega = {
  id: '1',
  orderId: '1',
  orderCode: 'PED-1',
  cliente: 'MARIA EJEMPLO',
  telefono: '900111222',
  agencia: 'AV. EJEMPLO',
  trackingCode: 'AB12 (guía 12345678)',
  creado: '2026-12-20T15:00:00Z',
  contraEntrega: true,
  saldoCents: 5900,
  clave: '4321',
  llegoAt: null,
  cobroAvisadoAt: null,
  pagadoAt: null,
  claveEnviadaAt: null,
};

describe('la clave no sale antes de pagar', () => {
  it('con saldo pendiente no se da', () => {
    expect(permisoDeClave(VISERA, ENVIO)).toEqual({ darClave: false, saldoCents: 5900, faltaDecidir: false });
  });
  it('en La Visera, sin decidir tampoco; en otra tienda sigue como siempre', () => {
    const sinDecidir = { contraEntrega: null, saldoCents: null, pagadoAt: null };
    expect(permisoDeClave(VISERA, sinDecidir).darClave).toBe(false);
    expect(permisoDeClave('otra-tienda', sinDecidir).darClave).toBe(true);
  });
  it('pagado o sin deuda sí se da', () => {
    expect(permisoDeClave(VISERA, { ...ENVIO, pagadoAt: '2026-12-22' }).darClave).toBe(true);
    expect(permisoDeClave(VISERA, { ...ENVIO, contraEntrega: false }).darClave).toBe(true);
  });
  it('ningún mensaje previo al pago la lleva, aunque se la pasen', () => {
    const aviso = { nombre: 'Maria', tienda: 'X', boletaUrl: null, codigo: 'AB12', clave: '4321', saldoCents: 5900 };
    expect(mensajeBoleta(aviso)).not.toContain('4321');
    expect(mensajeBoleta(aviso)).toContain('S/ 59');
    expect(mensajeCobro(ENVIO)).not.toContain('4321');
    expect(mensajeClave(ENVIO)).toContain('4321');
  });
  it('la nota marca quién debe', () => {
    const { texto } = armarNotaBoletas([
      { tienda: 'X', cliente: 'MARIA', telefono: null, agencia: null, codigo: 'AB12', clave: null, boletaUrl: null, saldoCents: 5900 },
    ]);
    expect(texto).toContain('☐ Maria · debe S/ 59');
  });
});

describe('pasos', () => {
  it('avanza en orden', () => {
    expect(etapaDe({ ...ENVIO, contraEntrega: null })).toBe('decidir');
    expect(etapaDe({ ...ENVIO, contraEntrega: false })).toBe('sindeuda');
    expect(etapaDe(ENVIO)).toBe('camino');
    expect(etapaDe({ ...ENVIO, llegoAt: 'x' })).toBe('cobrar');
    expect(etapaDe({ ...ENVIO, llegoAt: 'x', pagadoAt: 'x' })).toBe('clave');
    expect(etapaDe({ ...ENVIO, llegoAt: 'x', pagadoAt: 'x', claveEnviadaAt: 'x' })).toBe('recoger');
  });
  it('cuenta los días en hora de Lima', () => {
    // 21/12 a las 23:30 de Lima ya es 22/12 en UTC.
    const llego = '2026-12-22T04:30:00Z';
    expect(diasQueQuedan(llego, new Date('2026-12-22T15:00:00Z'))).toBe(2);
    expect(diasQueQuedan(llego, new Date('2026-12-24T15:00:00Z'))).toBe(0);
    expect(diasQueQuedan(llego, new Date('2026-12-25T15:00:00Z'))).toBe(-1);
  });
  it('separa guía y código', () => {
    expect(partirCodigo('AB12 (guía 12345678)')).toEqual({ codigo: 'AB12', guia: '12345678' });
    expect(partirCodigo(null)).toBeNull();
  });
});
