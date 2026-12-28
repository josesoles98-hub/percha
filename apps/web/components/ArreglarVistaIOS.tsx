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
 * Remedios, todos inofensivos cuando no hay desfase:
 * 1. Al soltar un campo de texto, mover el scroll 1 px y devolverlo para que
 *    Safari recalcule la vista.
 * 2. Con Percha instalada en la pantalla de inicio (28/12/2026): iOS deja el
 *    área de la app encogida a la altura que tenía con el teclado abierto, y
 *    visualViewport se encoge igual, así que medirlo no sirve (por eso el
 *    remedio 3 solo no bastó). Como la app usa toda la pantalla
 *    (black-translucent + viewport-fit=cover), su altura sana es la de la
 *    pantalla (o la mayor que tuvo en este teléfono, ver altoSano): lo que
 *    falte se le devuelve a lo fijo de abajo.
 * 3. En Safari, medir el desfase real (visualViewport).
 * Los desfases se publican en --ios-abajo y --ios-arriba, que usan las
 * utilidades `fija-abajo` y `fija-arriba` de globals.css.
 * 4. Al salir de la app se suelta el campo enfocado, para no volver con el
 *    campo activo pero sin teclado (así parecía que se seguía escribiendo y
 *    no se corregía nada).
 *
 * Mientras se escribe (teclado abierto) o con zoom, no se corrige nada: ahí el
 * desfase es el normal de iOS.
 */
const CAMPO =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Desfases menores son la barra de Safari animándose, no el error. */
const UMBRAL = 40;

/** Alto de la pantalla en la orientación actual (iOS no intercambia screen.width/height al girar). */
export function altoDePantalla() {
  const tipo = screen.orientation?.type;
  const horizontal = tipo
    ? tipo.startsWith('landscape')
    : window.matchMedia('(orientation: landscape)').matches;
  return horizontal ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
}

/**
 * Mayor alto que tuvo la app en este teléfono y orientación (guardado entre
 * aperturas, nunca más que la pantalla). Es la referencia de «sana»: así, si en
 * algún modelo la app no llega a medir toda la pantalla, no se empuja la barra
 * fuera del borde.
 */
function altoSano(alto: number) {
  const clave = `percha:alto-sano:${alto}`;
  let guardado = 0;
  try {
    guardado = Number(localStorage.getItem(clave)) || 0;
    const ahora = window.innerHeight;
    // Solo cuenta un alto casi de pantalla completa: uno encogido nunca se guarda como sano.
    if (ahora > guardado && ahora <= alto + 2 && ahora >= alto - 80) {
      guardado = ahora;
      localStorage.setItem(clave, String(ahora));
    }
  } catch {
    // Sin almacenamiento: se usa la pantalla como referencia.
  }
  return guardado ? Math.min(guardado, alto) : alto;
}

/**
 * Cuánto hay que mover lo fijo de abajo (y de arriba) con el teclado ya cerrado.
 * En la app de la pantalla de inicio manda el alto que falta respecto del sano;
 * si no falta nada (o en Safari), lo que diga visualViewport.
 */
export function calcularDesfase(m: {
  enApp: boolean;
  alto: number;
  altoSano: number;
  innerHeight: number;
  vvAlto: number;
  vvArriba: number;
}): { abajo: number; arriba: number } {
  const encogida = m.enApp ? m.altoSano - m.innerHeight : 0;
  if (encogida > UMBRAL && encogida < m.alto * 0.6) {
    return { abajo: Math.round(encogida), arriba: 0 };
  }
  const desfase = m.vvArriba + m.vvAlto - m.innerHeight;
  return {
    abajo: Math.abs(desfase) > UMBRAL ? Math.round(desfase) : 0,
    arriba: Math.abs(m.vvArriba) > UMBRAL ? Math.round(m.vvArriba) : 0,
  };
}

/** Percha abierta desde la pantalla de inicio del iPhone (no en Safari). */
export function esAppDeIPhone() {
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  return standalone && /iPhone|iPod/.test(navigator.userAgent);
}

export function ArreglarVistaIOS() {
  useEffect(() => {
    const esIOS =
      /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const vv = window.visualViewport;
    if (!esIOS || !vv) return;

    const raiz = document.documentElement;
    const enApp = esAppDeIPhone();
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
        const alto = altoDePantalla();
        ({ abajo, arriba } = calcularDesfase({
          enApp,
          alto,
          altoSano: enApp ? altoSano(alto) : alto,
          innerHeight: window.innerHeight,
          vvAlto: vv.height,
          vvArriba: vv.offsetTop,
        }));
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

    const alCambiarVisibilidad = () => {
      if (document.visibilityState === 'hidden') {
        const activo = document.activeElement;
        if (activo instanceof HTMLElement && activo.matches(CAMPO)) activo.blur();
        return;
      }
      esperas.push(window.setTimeout(recolocar, 300), window.setTimeout(pedirMedida, 800));
    };

    vv.addEventListener('resize', pedirMedida);
    vv.addEventListener('scroll', pedirMedida);
    window.addEventListener('scroll', pedirMedida, { passive: true });
    window.addEventListener('pageshow', pedirMedida);
    window.addEventListener('orientationchange', pedirMedida);
    document.addEventListener('focusin', pedirMedida);
    document.addEventListener('focusout', alSoltarCampo);
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    window.addEventListener('resize', pedirMedida);
    pedirMedida();

    return () => {
      vv.removeEventListener('resize', pedirMedida);
      vv.removeEventListener('scroll', pedirMedida);
      window.removeEventListener('scroll', pedirMedida);
      window.removeEventListener('pageshow', pedirMedida);
      window.removeEventListener('orientationchange', pedirMedida);
      document.removeEventListener('focusin', pedirMedida);
      document.removeEventListener('focusout', alSoltarCampo);
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
      window.removeEventListener('resize', pedirMedida);
      esperas.forEach((t) => window.clearTimeout(t));
      if (cuadro) cancelAnimationFrame(cuadro);
      raiz.style.removeProperty('--ios-abajo');
      raiz.style.removeProperty('--ios-arriba');
    };
  }, []);

  return null;
}
