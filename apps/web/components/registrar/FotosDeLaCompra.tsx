'use client';

/**
 * Fotos de lo que compró el cliente, en los formularios públicos de registro
 * (/registrar y /completar). Son OBLIGATORIAS: sin foto la dueña no puede
 * saber qué prendas son de quién (12/12/2026, pedido de la dueña).
 *
 * `resaltar` pinta la sección de rojo cuando ya intentó enviar sin foto, y
 * `AvisoFaltaFoto` es el aviso grande que le sale al tocar el botón sin foto.
 */

type Foto = { blob: Blob; previewUrl: string };

export const ID_SECCION_FOTOS = 'fotos-de-la-compra';

export function FotosDeLaCompra({
  fotos,
  procesando,
  max,
  resaltar,
  tienda,
  onAgregar,
  onQuitar,
}: {
  fotos: Foto[];
  procesando: boolean;
  max: number;
  resaltar: boolean;
  tienda: string;
  onAgregar: (files: FileList) => void;
  onQuitar: (indice: number) => void;
}) {
  const marcar = resaltar && fotos.length === 0;
  return (
    <div
      id={ID_SECCION_FOTOS}
      className={`scroll-mt-6 rounded-[--radius-card] ${
        marcar ? '-mx-3 border-2 border-status-sold bg-status-sold/10 p-3' : ''
      }`}
    >
      <span className="mb-1.5 flex items-center gap-2 text-label">
        Fotos de lo que compraste
        <span className="rounded-full bg-status-sold px-2 py-0.5 text-caption font-semibold text-white">
          Obligatorio
        </span>
      </span>
      <p className={`mb-2 text-caption ${marcar ? 'font-semibold text-status-sold' : 'text-muted'}`}>
        {marcar
          ? '📷 Sube al menos 1 foto para poder registrar tu pedido.'
          : `Sube una foto o captura de cada prenda que compraste, así ${tienda} reconoce tu pedido al empacarlo.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {fotos.map((f, indice) => (
          <div key={indice} className="relative w-24">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.previewUrl} alt="" className="aspect-[3/4] w-full rounded-[--radius-card] object-cover" />
            <button
              type="button"
              onClick={() => onQuitar(indice)}
              aria-label="Quitar foto"
              className="tap absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-caption text-white"
            >
              ✕
            </button>
          </div>
        ))}

        {fotos.length < max && (
          <label
            className={`tap flex aspect-[3/4] w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-[--radius-card] border border-dashed text-caption ${
              marcar ? 'border-status-sold bg-bg text-status-sold' : 'border-line bg-surface text-muted'
            }`}
          >
            {procesando ? (
              'Cargando…'
            ) : (
              <>
                <span aria-hidden>📷</span>
                <span>{fotos.length === 0 ? 'Subir foto' : 'Agregar'}</span>
              </>
            )}
            <SelectorDeFotos onElegir={onAgregar} />
          </label>
        )}
      </div>
    </div>
  );
}

/** Aviso grande, en medio de la pantalla, cuando intenta registrarse sin foto. */
export function AvisoFaltaFoto({
  onCerrar,
  onAgregar,
}: {
  onCerrar: () => void;
  onAgregar: (files: FileList) => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="aviso-falta-foto"
      className="fixed inset-0 z-[80] flex items-center justify-center px-5"
    >
      <button type="button" aria-label="Cerrar" onClick={onCerrar} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-sm rounded-[--radius-card] bg-bg p-6 text-center shadow-xl">
        <p className="text-[56px] leading-none" aria-hidden>
          📷
        </p>
        <h2 id="aviso-falta-foto" className="mt-3 text-title">
          Falta la foto de tu prenda
        </h2>
        <p className="mt-2 text-label text-muted">
          Para registrar tu pedido tienes que subir <b className="text-ink">al menos 1 foto</b> de lo que
          compraste. Puede ser la captura del grupo de WhatsApp.
        </p>
        <p className="mt-2 text-label text-muted">Sin la foto no podemos saber qué prendas son tuyas.</p>
        <label className="tap mt-5 block w-full cursor-pointer rounded-[--radius-control] bg-accent px-4 py-3.5 font-semibold text-accent-ink">
          📷 Subir foto ahora
          <SelectorDeFotos onElegir={onAgregar} />
        </label>
        <button type="button" onClick={onCerrar} className="tap mt-3 w-full py-2 text-label text-muted">
          Cerrar
        </button>
      </div>
    </div>
  );
}

function SelectorDeFotos({ onElegir }: { onElegir: (files: FileList) => void }) {
  return (
    <input
      type="file"
      accept="image/*"
      multiple
      className="hidden"
      onChange={(e) => {
        if (e.target.files?.length) onElegir(e.target.files);
        e.target.value = '';
      }}
    />
  );
}
