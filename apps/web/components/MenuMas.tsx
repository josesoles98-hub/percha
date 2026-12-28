'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useSyncExternalStore } from 'react';

/**
 * Menú «Más» en botones (28/12/2026): buscador, lo pendiente de hoy, lo que
 * más se usa en este teléfono y botones grandes por color, agrupados por tema.
 * Reemplaza la lista larga de filas, donde costaba encontrar cada cosa.
 */

export type GrupoMas = 'ventas' | 'prendas' | 'publicar' | 'bots';

export type AccesoMas = {
  href: string;
  icono: string;
  etiqueta: string;
  /** Otras palabras con las que se puede buscar (sin tildes). */
  palabras: string;
  grupo: GrupoMas;
  /** Número del globito rojo (pendientes). */
  globo?: number;
};

export type PendienteMas = {
  href: string;
  n: number;
  texto: string;
  tono: 'rojo' | 'ambar' | 'azul';
};

const GRUPOS: { clave: GrupoMas; titulo: string; color: number }[] = [
  { clave: 'ventas', titulo: '🛍️ Ventas', color: 1 },
  { clave: 'prendas', titulo: '📸 Prendas y fotos', color: 2 },
  { clave: 'publicar', titulo: '📣 Publicar y anuncios', color: 3 },
  { clave: 'bots', titulo: '🤖 Bots y tienda', color: 4 },
];

const COLOR_DE_GRUPO = Object.fromEntries(GRUPOS.map((g) => [g.clave, g.color])) as Record<GrupoMas, number>;

const TONO: Record<PendienteMas['tono'], string> = {
  rojo: 'text-status-sold',
  ambar: 'text-status-reserved',
  azul: 'text-accent',
};

/** Mientras el teléfono no tenga historial, «Lo que más usas» muestra estos. */
const FAVORITOS_INICIALES = ['/registro', '/instagram', '/carga-rapida'];

/** Cuántas veces se entró a cada acceso desde este teléfono: { href: veces }. */
const CLAVE_USOS = 'percha:mas-usos';

function suscribirUsos(avisar: () => void) {
  window.addEventListener('storage', avisar);
  return () => window.removeEventListener('storage', avisar);
}

function leerUsos(): string {
  try {
    return localStorage.getItem(CLAVE_USOS) ?? '';
  } catch {
    return '';
  }
}

function contarUsos(raw: string): Record<string, number> {
  try {
    const datos = JSON.parse(raw || '{}');
    return datos && typeof datos === 'object' ? (datos as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function anotarUso(href: string) {
  try {
    const usos = contarUsos(leerUsos());
    usos[href] = (usos[href] ?? 0) + 1;
    localStorage.setItem(CLAVE_USOS, JSON.stringify(usos));
  } catch {
    // Sin almacenamiento (modo privado): el menú funciona igual, sin favoritos propios.
  }
}

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function MenuMas({
  accesos,
  pendientes,
}: {
  accesos: AccesoMas[];
  pendientes: PendienteMas[];
}) {
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const usosRaw = useSyncExternalStore(suscribirUsos, leerUsos, () => '');

  const favoritos = useMemo(() => {
    const usos = contarUsos(usosRaw);
    const porHref = new Map(accesos.map((a) => [a.href, a]));
    const usados = Object.entries(usos)
      .filter(([href, veces]) => porHref.has(href) && veces > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([href]) => href);
    const elegidos = [...new Set([...usados, ...FAVORITOS_INICIALES])]
      .filter((href) => porHref.has(href))
      .slice(0, 3);
    return elegidos.map((href) => porHref.get(href) as AccesoMas);
  }, [usosRaw, accesos]);

  const palabras = normalizar(busca).split(/\s+/).filter(Boolean);
  const resultados = palabras.length
    ? accesos.filter((a) => {
        const texto = normalizar(`${a.etiqueta} ${a.palabras}`);
        return palabras.every((p) => texto.includes(p));
      })
    : [];

  const hoy = pendientes.filter((p) => p.n > 0);

  return (
    <>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const primero = resultados[0];
          if (primero) {
            anotarUso(primero.href);
            router.push(primero.href);
          }
        }}
        className="relative"
      >
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="🔎 ¿A dónde quieres ir?"
          aria-label="Buscar en el menú"
          enterKeyHint="go"
          autoComplete="off"
          className="h-12 w-full rounded-(--radius-card) border-[1.5px] border-line bg-surface pl-3.5 pr-11 text-ink placeholder:text-muted focus:border-accent focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca('')}
            aria-label="Borrar búsqueda"
            className="tap absolute right-0 top-0 flex h-12 items-center justify-center text-muted"
          >
            ✕
          </button>
        )}
      </form>

      {palabras.length > 0 ? (
        resultados.length > 0 ? (
          <Seccion titulo="Resultados">
            {resultados.map((a) => (
              <Boton key={a.href} acceso={a} color={COLOR_DE_GRUPO[a.grupo]} />
            ))}
          </Seccion>
        ) : (
          <p className="py-8 text-center text-muted">
            No encontré «{busca.trim()}». Prueba con otra palabra.
          </p>
        )
      ) : (
        <>
          {hoy.length > 0 && (
            <section>
              <h2 className="mx-1 mb-2 mt-5 text-label font-semibold text-muted">⚡ Para hoy</h2>
              <div className="grid grid-cols-2 gap-2">
                {hoy.map((p) => (
                  <Link
                    key={p.href}
                    href={p.href}
                    onClick={() => anotarUso(p.href)}
                    className="tap block rounded-(--radius-card) border border-line bg-surface p-3"
                  >
                    <b className={`block text-[1.875rem] leading-none ${TONO[p.tono]}`}>{p.n}</b>
                    <span className="mt-1 block text-label text-muted">{p.texto}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <Seccion titulo="⭐ Lo que más usas">
            {favoritos.map((a) => (
              <Boton key={a.href} acceso={a} color={0} />
            ))}
          </Seccion>

          {GRUPOS.map((g) => {
            const delGrupo = accesos.filter((a) => a.grupo === g.clave);
            if (delGrupo.length === 0) return null;
            return (
              <Seccion key={g.clave} titulo={g.titulo}>
                {delGrupo.map((a) => (
                  <Boton key={a.href} acceso={a} color={g.color} />
                ))}
              </Seccion>
            );
          })}
        </>
      )}
    </>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mx-1 mb-2 mt-5 text-label font-semibold text-muted">{titulo}</h2>
      <div className="grid grid-cols-3 gap-2">{children}</div>
    </section>
  );
}

function Boton({ acceso, color }: { acceso: AccesoMas; color: number }) {
  const { href, icono, etiqueta, globo } = acceso;
  return (
    <Link
      href={href}
      onClick={() => anotarUso(href)}
      aria-label={globo ? `${etiqueta}, ${globo} pendientes` : etiqueta}
      style={{ background: `var(--mas-${color})` }}
      className="tap relative flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-(--radius-card) px-1.5 py-2.5 text-center text-[0.84rem] font-semibold leading-tight text-ink"
    >
      <span aria-hidden className="text-[1.75rem] leading-none">
        {icono}
      </span>
      <span>{etiqueta}</span>
      {globo ? (
        <span
          aria-hidden
          className="absolute right-1.5 top-1.5 rounded-full bg-status-sold px-1.5 text-[11px] font-bold leading-[18px] text-white"
        >
          {globo}
        </span>
      ) : null}
    </Link>
  );
}
