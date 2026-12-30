import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatRelative, formatShortDate } from '@percha/core';

import { getMembresia } from '@/lib/data/tienda-activa';
import {
  aSegmento,
  cuentaDeSegmento,
  DIAS_DORMIDO,
  estadosDe,
  ETIQUETA_CANAL,
  ETIQUETA_ESTADO,
  linkWhatsAppCliente,
  listarClientesCrm,
  listarInteresados,
  ORIGEN_CORTO,
  POR_PAGINA,
  resumenCrm,
  SEGMENTOS,
  type ClienteCrm,
  type Interesado,
  type Segmento,
} from '@/lib/data/crm';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const AYUDA: Partial<Record<Segmento, string>> = {
  recurrentes: 'Te compraron 2 veces o más. Son tus mejores clientes.',
  una: 'Compraron una sola vez. Vale la pena invitarlos a volver.',
  nuevos: `Hicieron su primera compra en los últimos ${DIAS_DORMIDO} días.`,
  dormidos: `No compran hace más de ${DIAS_DORMIDO} días. Los que más compraron salen primero.`,
  anuncio: 'Llegaron por un anuncio de Facebook o Instagram.',
  interesados: 'Te escribieron pero todavía no compran. Los más recientes salen primero.',
};

/** Los cuatro grupos grandes van arriba, como botones; el resto, como filtros. */
const PRINCIPALES: { id: Segmento; texto: string }[] = [
  { id: 'todos', texto: 'Clientes' },
  { id: 'recurrentes', texto: '🔁 Recurrentes' },
  { id: 'dormidos', texto: '😴 Dormidos' },
  { id: 'interesados', texto: '👀 Interesados' },
];

const numero = (n: number) => n.toLocaleString('es-PE');

/**
 * Clientes como CRM: quién compra, quién dejó de comprar y quién preguntó
 * pero no compró. Reemplaza los contactos y etiquetas de HighLevel.
 */
export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ver?: string; tag?: string; p?: string }>;
}) {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const params = await searchParams;
  const q = params.q ?? '';
  const etiqueta = params.tag ?? '';
  const segmento = aSegmento(params.ver);
  const pagina = Math.max(1, Number.parseInt(params.p ?? '1', 10) || 1);
  const storeId = membresia.storeId;

  const [resumen, clientes, interesados] = await Promise.all([
    resumenCrm(supabase, storeId),
    segmento === 'interesados'
      ? null
      : listarClientesCrm(supabase, storeId, { segmento, etiqueta, q, pagina }),
    segmento === 'interesados' ? listarInteresados(supabase, storeId, { q, pagina }) : null,
  ]);

  const filas = clientes?.filas.length ?? interesados?.filas.length ?? 0;
  const hayMas = clientes?.hayMas ?? interesados?.hayMas ?? false;

  /** Arma el link conservando lo que no se está cambiando. */
  function link(cambios: { ver?: Segmento; tag?: string; p?: number }) {
    const sp = new URLSearchParams();
    const ver = cambios.ver ?? segmento;
    const tag = 'tag' in cambios || 'ver' in cambios ? (cambios.tag ?? '') : etiqueta;
    if (ver !== 'todos') sp.set('ver', ver);
    if (tag) sp.set('tag', tag);
    if (q && !('ver' in cambios) && !('tag' in cambios)) sp.set('q', q);
    if (cambios.p && cambios.p > 1) sp.set('p', String(cambios.p));
    const texto = sp.toString();
    return texto ? `/clientes?${texto}` : '/clientes';
  }

  const chip = (activo: boolean) =>
    `tap rounded-full border px-3 py-1.5 text-label transition-colors ${
      activo ? 'border-accent bg-accent font-semibold text-accent-ink' : 'border-line bg-surface text-ink'
    }`;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
        <h1 className="text-title">Clientes</h1>
      </header>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PRINCIPALES.map((s) => (
          <Link
            key={s.id}
            href={link({ ver: s.id })}
            aria-current={segmento === s.id && !etiqueta ? 'page' : undefined}
            className={`tap rounded-[--radius-card] border px-3 py-2.5 transition-colors ${
              segmento === s.id && !etiqueta ? 'border-accent bg-accent-soft' : 'border-line bg-surface'
            }`}
          >
            <p className="text-title tabular-nums">{numero(cuentaDeSegmento(resumen, s.id))}</p>
            <p className="text-caption text-muted">{s.texto}</p>
          </Link>
        ))}
      </section>

      <form action="/clientes" className="pt-3">
        {segmento !== 'todos' && <input type="hidden" name="ver" value={segmento} />}
        {etiqueta && <input type="hidden" name="tag" value={etiqueta} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={
            segmento === 'interesados' ? 'Buscar por nombre o celular' : 'Buscar por nombre, documento o celular'
          }
          aria-label="Buscar"
          className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 outline-none focus:border-accent"
        />
      </form>

      <nav aria-label="Más filtros" className="mt-3 flex flex-wrap gap-1.5">
        {SEGMENTOS.filter((s) => !PRINCIPALES.some((p) => p.id === s.id)).map((s) => (
          <Link key={s.id} href={link({ ver: s.id })} className={chip(segmento === s.id && !etiqueta)}>
            {s.etiqueta} <span className="tabular-nums opacity-70">{numero(cuentaDeSegmento(resumen, s.id))}</span>
          </Link>
        ))}
        {resumen.etiquetas.map((e) => (
          <Link key={e} href={link({ ver: 'todos', tag: e })} className={chip(etiqueta === e)}>
            🏷️ {e}
          </Link>
        ))}
      </nav>

      {AYUDA[segmento] && !etiqueta && <p className="pt-2 text-caption text-muted">{AYUDA[segmento]}</p>}

      {filas === 0 ? (
        <section className="flex flex-col items-center gap-3 py-20 text-center">
          <div className="text-5xl" aria-hidden>
            👥
          </div>
          <h2 className="text-title">{q ? 'Sin resultados' : 'Nadie por aquí todavía'}</h2>
          <p className="max-w-xs text-muted">
            {q ? 'Prueba con otro nombre o número.' : 'Los clientes se guardan solos cuando registran su pedido.'}
          </p>
        </section>
      ) : (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[--radius-card] border border-line bg-surface">
          {clientes?.filas.map((c) => <FilaCliente key={c.id} cliente={c} />)}
          {interesados?.filas.map((i) => <FilaInteresado key={i.id} contacto={i} />)}
        </ul>
      )}

      {(pagina > 1 || hayMas) && (
        <nav className="flex items-center justify-between py-4 text-label">
          {pagina > 1 ? (
            <Link href={link({ p: pagina - 1 })} className="tap text-accent">
              ‹ Anteriores
            </Link>
          ) : (
            <span />
          )}
          <span className="text-caption text-muted">
            {numero((pagina - 1) * POR_PAGINA + 1)}–{numero((pagina - 1) * POR_PAGINA + filas)}
          </span>
          {hayMas ? (
            <Link href={link({ p: pagina + 1 })} className="tap text-accent">
              Siguientes ›
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
      <div className="h-8" />
    </main>
  );
}

function BotonWhatsApp({ telefono, nombre }: { telefono: string | null; nombre: string }) {
  const href = linkWhatsAppCliente(telefono);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={`Escribir a ${nombre} por WhatsApp`}
      className="tap mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25d366] text-xl"
    >
      <span aria-hidden>💬</span>
    </a>
  );
}

function Marca({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-caption text-ink">{children}</span>
  );
}

function FilaCliente({ cliente }: { cliente: ClienteCrm }) {
  const estados = estadosDe(cliente);
  return (
    <li className="flex items-center">
      <Link href={`/clientes/${cliente.id}`} className="tap min-w-0 flex-1 px-4 py-3">
        <p className="truncate font-medium">{cliente.fullName}</p>
        <p className="text-caption text-muted">
          {cliente.pedidos === 0
            ? 'Sin pedidos'
            : `${cliente.pedidos} ${cliente.pedidos === 1 ? 'pedido' : 'pedidos'}`}
          {cliente.ultimaCompra ? ` · última compra ${formatRelative(cliente.ultimaCompra)}` : ''}
        </p>
        {(estados.length > 0 || cliente.origen || cliente.etiquetas.length > 0) && (
          <p className="mt-1.5 flex flex-wrap gap-1">
            {estados.map((e) => (
              <Marca key={e}>{ETIQUETA_ESTADO[e]}</Marca>
            ))}
            {cliente.origen && <Marca>{ORIGEN_CORTO[cliente.origen]}</Marca>}
            {cliente.etiquetas.map((e) => (
              <Marca key={e}>🏷️ {e}</Marca>
            ))}
          </p>
        )}
      </Link>
      <BotonWhatsApp telefono={cliente.phone} nombre={cliente.fullName} />
    </li>
  );
}

function FilaInteresado({ contacto }: { contacto: Interesado }) {
  const nombre = contacto.nombre ?? contacto.telefono ?? 'Sin nombre';
  return (
    <li className="flex items-center">
      <div className="min-w-0 flex-1 px-4 py-3">
        <p className="truncate font-medium">{nombre}</p>
        <p className="text-caption text-muted">
          {contacto.telefono && contacto.nombre ? `${contacto.telefono} · ` : ''}
          {ETIQUETA_CANAL[contacto.canal]}
          {contacto.llego ? ` · escribió el ${formatShortDate(contacto.llego)}` : ''}
          {!contacto.telefono && contacto.canal === 'whatsapp' ? ' · WhatsApp oculta su número' : ''}
        </p>
        {contacto.deAnuncio && (
          <p className="mt-1.5 flex flex-wrap gap-1">
            <Marca>📣 Anuncio</Marca>
          </p>
        )}
      </div>
      <BotonWhatsApp telefono={contacto.telefono} nombre={nombre} />
    </li>
  );
}
