import { describe, expect, it } from 'vitest';

import { interpretarEntrada } from '../entrada-rapida';

const TALLAS = [
  ...['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'One Size', '12', '14', '16'].map((label, i) => ({
    id: `r${i}`,
    label,
    group: 'ropa',
  })),
  ...['28', '30', '32', '33', '34', '36', '38', '40'].map((label, i) => ({ id: `p${i}`, label, group: 'pantalon' })),
  ...['36', '37', '38', '40', '42'].map((label, i) => ({ id: `c${i}`, label, group: 'calzado' })),
];
const MARCAS = [{ name: 'Nike' }, { name: 'LEVI’S' }, { name: 'Old Navy' }, { name: 'Tommy Hilfiger' }];

const leer = (texto: string) => interpretarEntrada(texto, TALLAS, MARCAS);

describe('interpretarEntrada', () => {
  it('marca, talla y precio', () => {
    expect(leer('Nike M 45')).toMatchObject({ marca: 'Nike', marcaNueva: false, talla: { label: 'M' }, precio: '45' });
  });

  it('reconoce la marca de la tienda aunque se escriba distinto', () => {
    expect(leer('levis 32 60')).toMatchObject({ marca: 'LEVI’S', talla: { label: '32', group: 'pantalon' }, precio: '60' });
    expect(leer('old navy xl 39')).toMatchObject({ marca: 'Old Navy', talla: { label: 'XL' } });
    expect(leer('tommy hilfiger l 89')).toMatchObject({ marca: 'Tommy Hilfiger', talla: { label: 'L' } });
  });

  it('marca nueva con mayúscula inicial', () => {
    expect(leer('eddie bauer l 53')).toMatchObject({ marca: 'Eddie Bauer', marcaNueva: true, precio: '53' });
  });

  it('solo talla y precio deja la marca sin tocar', () => {
    expect(leer('M 45')).toMatchObject({ marca: null, talla: { label: 'M' }, precio: '45' });
  });

  it('tallas especiales', () => {
    expect(leer('Champion one size 35').talla?.label).toBe('One Size');
    expect(leer('Nike xxxl 50').talla?.label).toBe('3XL');
    expect(leer('Nike 2xl 50').talla?.label).toBe('XXL');
    expect(leer('Zara 14 40').talla?.label).toBe('14');
  });

  it('el 36 es de pantalón antes que de calzado', () => {
    expect(leer('Levis 36 70').talla).toMatchObject({ label: '36', group: 'pantalon' });
  });

  it('precio con decimales o con S/', () => {
    expect(leer('Nike M 45.90').precio).toBe('45.90');
    expect(leer('Nike M S/45').precio).toBe('45');
    expect(leer('Nike M 45,5').precio).toBe('45.5');
  });

  it('sin talla: el número es el precio', () => {
    expect(leer('Nike 45')).toMatchObject({ marca: 'Nike', talla: null, precio: '45' });
  });
});
