import { describe, expect, it } from 'vitest';

import { armarNotaBoletas, mensajeBoleta } from '../aviso-boleta';

// Datos inventados, no son de ningún cliente real.
const AVISO = {
  tienda: 'TIENDA UNO',
  cliente: 'JUAN CARLOS PEREZ GOMEZ',
  telefono: '900111222',
  agencia: 'AV. EJEMPLO',
  codigo: 'ABCD (guía 12345678)',
  clave: '1234',
  boletaUrl: 'https://ejemplo.test/boleta.pdf?token=a&b=1',
};

describe('mensajeBoleta', () => {
  it('lleva el link, el código y la clave', () => {
    const texto = mensajeBoleta({
      nombre: 'Juan',
      tienda: 'TIENDA UNO',
      boletaUrl: AVISO.boletaUrl,
      codigo: AVISO.codigo,
      clave: '1234',
    });
    expect(texto).toContain('¡Hola, Juan! ☺️');
    expect(texto).toContain(AVISO.boletaUrl);
    expect(texto).toContain('Clave de pedido: ABCD (guía 12345678)');
    expect(texto).toContain('🔑 Clave para recoger tu pedido: 1234');
    expect(texto).toContain('¡Gracias por elegir TIENDA UNO!');
  });

  it('sin PDF no menciona la guía', () => {
    const texto = mensajeBoleta({ nombre: 'Ana', tienda: 'X', boletaUrl: null, codigo: 'ZZ', clave: null });
    expect(texto).not.toContain('guía de envío');
    expect(texto).not.toContain('🔑');
  });
});

describe('armarNotaBoletas', () => {
  const fecha = new Date('2026-03-05T15:00:00Z');

  it('pone el título con la fecha de Lima y un ☐ con link por cliente', () => {
    const { html, texto } = armarNotaBoletas([AVISO], fecha);
    expect(texto.split('\n')[0]).toBe('Boletas por enviar 05/03');
    expect(html).toContain('☐ <a href="https://wa.me/51900111222?text=');
    expect(html).toContain('>Juan Carlos Perez Gomez · Av. Ejemplo</a>');
    // El & del link de la boleta va escapado dentro del atributo href.
    expect(html).not.toMatch(/href="[^"]*&b=/);
    expect(texto).toContain('clave 1234');
  });

  it('separa las tiendas y avisa desde qué WhatsApp va cada una', () => {
    const otra = { ...AVISO, tienda: 'TIENDA DOS', cliente: 'LOPEZ ANA' };
    const { texto } = armarNotaBoletas([AVISO, otra], fecha);
    expect(texto).toContain('TIENDA UNO (1) · desde el WhatsApp de TIENDA UNO');
    expect(texto).toContain('TIENDA DOS (1) · desde el WhatsApp de TIENDA DOS');
  });

  it('el saludo usa solo el primer nombre', () => {
    const { texto } = armarNotaBoletas([AVISO], fecha);
    const url = texto.split('\n').find((l) => l.startsWith('https://wa.me/'))!;
    expect(decodeURIComponent(url.split('text=')[1]!)).toContain('¡Hola, Juan! ☺️');
  });
});
