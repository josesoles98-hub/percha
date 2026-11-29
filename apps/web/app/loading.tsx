/**
 * Respuesta inmediata para las pantallas completas (subir prenda, poner
 * precio y talla, venta rápida…): se muestra en cuanto se toca el enlace,
 * mientras el servidor prepara la pantalla.
 */
export default function Cargando() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-safe" aria-busy="true">
      <span className="sr-only" role="status">
        Cargando…
      </span>
      <div className="animate-pulse space-y-4 py-4">
        <div className="h-6 w-32 rounded bg-surface" />
        <div className="h-64 rounded-[--radius-card] bg-surface" />
        <div className="h-11 rounded-[--radius-control] bg-surface" />
        <div className="h-11 rounded-[--radius-control] bg-surface" />
      </div>
    </div>
  );
}
