'use client';

import Script from 'next/script';

/**
 * Píxel de Meta en el catálogo público.
 *
 * Solo registra la visita (PageView) y, desde el catálogo, eventos que NO son
 * "Lead": ViewContent al abrir una prenda y Contact al tocar "La quiero". Así
 * se arma el público de quienes miraron el catálogo para volver a mostrarles
 * anuncios, sin mezclarse con los "clientes potenciales" que la campaña del
 * club VIP optimiza (esos los manda la landing, no el catálogo).
 */
export function PixelMeta({ id }: { id: string }) {
  return (
    <Script id={`pixel-meta-${id}`} strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${id}');fbq('track','PageView');`}
    </Script>
  );
}

type Fbq = (accion: 'track', evento: 'ViewContent' | 'Contact', datos?: Record<string, unknown>) => void;

/** Manda un evento al píxel si está cargado (si no, no hace nada). */
export function eventoPixel(evento: 'ViewContent' | 'Contact', datos?: Record<string, unknown>) {
  const fbq = (globalThis as { fbq?: Fbq }).fbq;
  if (typeof fbq === 'function') fbq('track', evento, datos);
}
