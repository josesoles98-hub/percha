'use client';

import { useEffect, useRef, useState } from 'react';

import { miniaturaDeModelo } from '@/lib/photos/foto-modelo';
import { createClient } from '@/lib/supabase/client';

/**
 * Foto de una persona del banco. Se pide recién cuando está por verse: el
 * banco pasa de 400 fotos (26/12) y pedirlas todas trababa el celular.
 */
export function MiniaturaModelo({ path, url: inicial = null, className }: { path: string; url?: string | null; className: string }) {
  const caja = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState(inicial);

  useEffect(() => {
    const el = caja.current;
    if (!el || url) return;
    let vigente = true;
    const ojo = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        ojo.disconnect();
        void miniaturaDeModelo(createClient(), path).then((u) => {
          if (vigente) setUrl(u);
        });
      },
      { rootMargin: '300px' },
    );
    ojo.observe(el);
    return () => {
      vigente = false;
      ojo.disconnect();
    };
  }, [path, url]);

  return (
    <span
      ref={caja}
      className={`block bg-line bg-cover bg-center ${className}`}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
    />
  );
}
