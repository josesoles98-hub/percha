'use client';

import { useEffect, useRef, useState } from 'react';

import { altoDePantalla } from './ArreglarVistaIOS';

/**
 * Diagnóstico TEMPORAL de la barra de abajo en iPhone.
 *
 * En el iPhone de la dueña la barra queda flotando a media pantalla y el
 * error no se reproduce en una computadora. Esta línea de números grises va
 * dentro del margen inferior de la propia barra (la franja blanca que se ve en
 * sus capturas), así aparece en cualquier captura que mande y muestra qué
 * medidas da iOS en ese momento. Solo en iPhone/iPad y solo hasta la fecha
 * de abajo; después no se muestra nada. Borrar cuando el error esté resuelto.
 * 28/12: vuelve hasta el 05/01 con `ex` (alto de la pantalla, contra el que
 * ahora se corrige) y `fo` (1 = hay un campo de texto enfocado).
 */
const MOSTRAR_HASTA = Date.parse('2027-01-05T00:00:00-05:00');

export function DiagVista() {
  const [texto, setTexto] = useState('');
  const ultimoTeclado = useRef<number | null>(null);

  useEffect(() => {
    const esIOS =
      /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!esIOS || Date.now() > MOSTRAR_HASTA) return;

    const vv = window.visualViewport;
    const standalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    let cuadro = 0;

    const medir = () => {
      cuadro = 0;
      const nav = document.querySelector('nav[aria-label="Navegación principal"]');
      const cab = document.querySelector('.fija-arriba');
      const nb = nav ? Math.round(nav.getBoundingClientRect().bottom) : -1;
      const ht = cab ? Math.round(cab.getBoundingClientRect().top) : -1;
      const raiz = getComputedStyle(document.documentElement);
      const kb =
        ultimoTeclado.current === null
          ? '-'
          : `${Math.round((Date.now() - ultimoTeclado.current) / 1000)}s`;
      const partes = [
        `ih${window.innerHeight}`,
        `sh${screen.height}`,
        `ex${altoDePantalla()}`,
        vv ? `vv${Math.round(vv.height)}/${Math.round(vv.offsetTop)}/${vv.scale.toFixed(2)}` : 'vv-',
        `ch${document.documentElement.clientHeight}`,
        `sy${Math.round(window.scrollY)}`,
        `nb${nb}`,
        `ht${ht}`,
        `ab${raiz.getPropertyValue('--ios-abajo').trim() || 0}`,
        `sa${standalone ? 1 : 0}`,
        `kb${kb}`,
        `fo${document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement ? 1 : 0}`,
      ];
      setTexto(partes.join(' '));
    };

    const pedir = () => {
      if (!cuadro) cuadro = requestAnimationFrame(medir);
    };
    const alSoltar = (e: FocusEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        ultimoTeclado.current = Date.now();
      }
      pedir();
    };

    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    vv?.addEventListener('resize', pedir);
    vv?.addEventListener('scroll', pedir);
    document.addEventListener('focusout', alSoltar);
    const reloj = window.setInterval(pedir, 2000);
    pedir();

    return () => {
      window.removeEventListener('scroll', pedir);
      window.removeEventListener('resize', pedir);
      vv?.removeEventListener('resize', pedir);
      vv?.removeEventListener('scroll', pedir);
      document.removeEventListener('focusout', alSoltar);
      window.clearInterval(reloj);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, []);

  if (!texto) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-4 truncate px-2 text-center font-mono text-[9px] leading-none text-muted/70"
    >
      {texto}
    </div>
  );
}
