'use client';

import { useEffect } from 'react';

/**
 * Arreglo para el iPhone: barras fijas que quedan flotando a media pantalla.
 *
 * Al cerrar el teclado (por ejemplo, después de buscar una prenda), iOS a veces
 * no devuelve la vista a su sitio: la pantalla que se ve y la que usa el
 * navegador para colocar lo «fijo» quedan desfasadas. Resultado: la barra de
 * abajo y el botón + aparecen a media pantalla y el buscador de arriba se
 * esconde.
 *
 * Dos remedios, los dos inofensivos cuando no hay desfase:
 * 1. Al soltar un campo de texto, mover el scroll 1 px y devolverlo para que
 *    Safari recalcule la vista.
 * 2. Medir el desfase real (visualViewport) y publicarlo en las variables
 *    --ios-abajo y --ios-arriba, que usan las utilidades `fija-abajo` y
 *    `fija-arriba` de globals.css para devolver cada barra a su borde.
 *
 * Mientras se escribe (teclado abierto) o con zoom, no se corrige nada: ahí el
 * desfase es el normal de iOS.
 */
const CAMPO =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Desfases menores son la barra de Safari animándose, no el error. */
const UMBRAL = 40;

export function ArreglarVistaIOS() {
  useEffect(() => {
    const esIOS =
      /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const vv = window.visualViewport;
    if (!esIOS || !vv) return;

    const raiz = document.documentElement;
    let abajoActual = 0;
    let arribaActual = 0;
    let cuadro = 0;
    const esperas: number[] = [];

    const escribiendo = () => {
      const activo = document.activeElement;
      return activo instanceof HTMLElement && activo.matches(CAMPO);
    };

    const medir = () => {
      cuadro = 0;
      let abajo = 0;
      let arriba = 0;
      if (!escribiendo() && vv.scale <= 1.01) {
        const desfase = vv.offsetTop + vv.height - window.innerHeight;
        if (Math.abs(desfase) > UMBRAL) abajo = Math.round(desfase);
        if (Math.abs(vv.offsetTop) > UMBRAL) arriba = Math.round(vv.offsetTop);
      }
      if (abajo !== abajoActual) {
        abajoActual = abajo;
        raiz.style.setProperty('--ios-abajo', `${abajo}px`);
      }
      if (arriba !== arribaActual) {
        arribaActual = arriba;
        raiz.style.setProperty('--ios-arriba', `${arriba}px`);
      }
    };

    const pedirMedida = () => {
      if (!cuadro) cuadro = requestAnimationFrame(medir);
    };

    const recolocar = () => {
      const x = window.scrollX;
      const y = window.scrollY;
      window.scrollTo(x, y + 1);
      requestAnimationFrame(() => {
        window.scrollTo(x, y);
        pedirMedida();
      });
    };

    const alSoltarCampo = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement) || !e.target.matches(CAMPO)) return;
      // El teclado tarda en bajar: se mide y se recoloca cuando ya cerró.
      esperas.push(
        window.setTimeout(() => {
          if (!escribiendo()) recolocar();
        }, 300),
        window.setTimeout(pedirMedida, 700),
      );
    };

    vv.addEventListener('resize', pedirMedida);
    vv.addEventListener('scroll', pedirMedida);
    window.addEventListener('scroll', pedirMedida, { passive: true });
    window.addEventListener('pageshow', pedirMedida);
    window.addEventListener('orientationchange', pedirMedida);
    document.addEventListener('focusin', pedirMedida);
    document.addEventListener('focusout', alSoltarCampo);
    pedirMedida();

    return () => {
      vv.removeEventListener('resize', pedirMedida);
      vv.removeEventListener('scroll', pedirMedida);
      window.removeEventListener('scroll', pedirMedida);
      window.removeEventListener('pageshow', pedirMedida);
      window.removeEventListener('orientationchange', pedirMedida);
      document.removeEventListener('focusin', pedirMedida);
      document.removeEventListener('focusout', alSoltarCampo);
      esperas.forEach((t) => window.clearTimeout(t));
      if (cuadro) cancelAnimationFrame(cuadro);
      raiz.style.removeProperty('--ios-abajo');
      raiz.style.removeProperty('--ios-arriba');
    };
  }, []);

  return null;
}
