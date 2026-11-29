/**
 * Lo que se ve AL INSTANTE al tocar una pestaña, mientras llegan los datos.
 *
 * Sin esto la pantalla anterior se quedaba quieta hasta que el servidor
 * respondía y la app se sentía trabada: ahora cada toque responde de
 * inmediato con el esqueleto de la pantalla nueva.
 */
export default function CargandoPantalla() {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe" aria-busy="true">
      <span className="sr-only" role="status">
        Cargando…
      </span>
      <div className="animate-pulse space-y-4 py-4">
        <div className="h-11 rounded-[--radius-control] bg-surface" />
        <div className="flex gap-2">
          <div className="h-8 w-20 rounded-full bg-surface" />
          <div className="h-8 w-28 rounded-full bg-surface" />
          <div className="h-8 w-24 rounded-full bg-surface" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-[--radius-card] border border-line">
              <div className="aspect-3/4 bg-surface" />
              <div className="space-y-2 p-2.5">
                <div className="h-4 w-16 rounded bg-surface" />
                <div className="h-3 w-24 rounded bg-surface" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
