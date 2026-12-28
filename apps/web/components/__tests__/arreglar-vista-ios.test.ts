import { describe, expect, it } from 'vitest';

import { calcularDesfase } from '../ArreglarVistaIOS';

// iPhone Pro Max vertical: la app de la pantalla de inicio mide 932 de alto.
const sana = { enApp: true, alto: 932, altoSano: 932, innerHeight: 932, vvAlto: 932, vvArriba: 0 };

describe('calcularDesfase', () => {
  it('no mueve nada si la app está sana', () => {
    expect(calcularDesfase(sana)).toEqual({ abajo: 0, arriba: 0 });
  });

  it('baja la barra lo que iOS dejó encogida la app al cerrar el teclado', () => {
    // La captura del 28/12: la barra a ~370 pt del borde.
    const encogida = { ...sana, innerHeight: 561, vvAlto: 561 };
    expect(calcularDesfase(encogida)).toEqual({ abajo: 371, arriba: 0 });
  });

  it('con el teclado numérico (más bajo) también la devuelve', () => {
    expect(calcularDesfase({ ...sana, innerHeight: 650, vvAlto: 650 }).abajo).toBe(282);
  });

  it('no confunde un desfase chico con el error', () => {
    expect(calcularDesfase({ ...sana, innerHeight: 908, vvAlto: 908 })).toEqual({ abajo: 0, arriba: 0 });
  });

  it('si el alto sano de este teléfono es menor que la pantalla, no empuja la barra fuera', () => {
    const sinBarraDeEstado = { ...sana, altoSano: 873, innerHeight: 873, vvAlto: 873 };
    expect(calcularDesfase(sinBarraDeEstado)).toEqual({ abajo: 0, arriba: 0 });
  });

  it('en horizontal compara contra el alto horizontal', () => {
    const horizontal = { ...sana, alto: 430, altoSano: 430, innerHeight: 430, vvAlto: 430 };
    expect(calcularDesfase(horizontal)).toEqual({ abajo: 0, arriba: 0 });
  });

  it('en Safari sigue usando visualViewport', () => {
    const safari = { enApp: false, alto: 932, altoSano: 932, innerHeight: 800, vvAlto: 650, vvArriba: 60 };
    expect(calcularDesfase(safari)).toEqual({ abajo: -90, arriba: 60 });
  });
});
