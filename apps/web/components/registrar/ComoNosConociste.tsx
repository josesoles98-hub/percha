'use client';

/**
 * «¿Cómo nos conociste?» — pregunta opcional al final del registro del
 * pedido. Con esto Percha arma el resumen «Anuncios vs ventas» (cuántos
 * clientes nuevos vienen de los anuncios). Va al final, cuando el cliente
 * ya compró, para no frenar a nadie.
 */
export const ORIGENES = [
  { valor: 'anuncio', etiqueta: 'Anuncio en Facebook o Instagram' },
  { valor: 'grupo', etiqueta: 'Grupo de WhatsApp' },
  { valor: 'amigo', etiqueta: 'Un amigo o familiar' },
  { valor: 'tiktok', etiqueta: 'TikTok' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const;

export type Origen = (typeof ORIGENES)[number]['valor'];

export function ComoNosConociste({
  valor,
  onCambio,
}: {
  valor: Origen | null;
  onCambio: (v: Origen | null) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 block text-label">
        ¿Cómo nos conociste? <span className="text-caption text-muted">(opcional)</span>
      </legend>
      <div className="space-y-2">
        {ORIGENES.map((o) => {
          const elegido = valor === o.valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={elegido}
              onClick={() => onCambio(elegido ? null : o.valor)}
              className={`tap flex w-full items-center gap-3 rounded-[--radius-control] border px-4 py-3 text-left text-label transition-colors ${
                elegido ? 'border-accent bg-accent/10' : 'border-line bg-surface'
              }`}
            >
              <span
                aria-hidden
                className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                  elegido ? 'border-[5px] border-accent' : 'border-line'
                }`}
              />
              {o.etiqueta}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Aviso corto de para qué se usan los datos (va encima del botón de enviar). */
export function AvisoDatos() {
  return (
    <p className="text-caption text-muted">
      Usamos tus datos para enviarte tu pedido y para mejorar nuestros anuncios.
    </p>
  );
}

/**
 * Cookies del píxel de Meta (_fbp/_fbc) si existen en este navegador: le
 * ayudan a Meta a reconocer a la persona que vio el anuncio. Si no hay, nada.
 */
export function cookiesMeta(): { fbp?: string; fbc?: string } {
  if (typeof document === 'undefined') return {};
  const leer = (n: string) =>
    document.cookie
      .split('; ')
      .find((c) => c.startsWith(`${n}=`))
      ?.slice(n.length + 1);
  const fbclid = new URLSearchParams(window.location.search).get('fbclid');
  return {
    fbp: leer('_fbp'),
    fbc: leer('_fbc') ?? (fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined),
  };
}
