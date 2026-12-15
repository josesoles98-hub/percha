'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

import { createClient } from '@/lib/supabase/client';
import { useToast, vibrar } from './Toast';

// ── Tipos (lo que guarda la función oficina-contenido) ──────────────────

export interface PrendaPieza {
  code: string;
  tipo: string | null;
  marca: string | null;
  talla: string | null;
  precio: number;
  con_modelo: boolean;
  foto: string | null;
  foto_mediana: string | null;
}

interface DatosVideo {
  gancho: string;
  tomas: string[];
  voz_en_off: string;
  texto_pantalla: string[];
  audio: string;
  caption_instagram: string;
  caption_tiktok: string;
  hashtags: string[];
}

interface DatosPublicacion {
  diapositivas: { texto: string; prenda: string }[];
  caption_instagram: string;
  hashtags: string[];
  /** Historias automáticas: «vendida» (prenda que se vendió) o «resena» (cliente contento). */
  sello?: 'vendida' | 'resena';
  cita?: string;
  ciudad?: string;
  foto?: string | null;
  aviso?: string;
}

interface DatosIdeas {
  ideas: { gancho: string; idea: string; formato: string; prendas: string[] }[];
}

export interface PiezaVista {
  id: string;
  tanda_id: string | null;
  tipo: 'video' | 'carrusel' | 'meme' | 'historia' | 'ideas';
  titulo: string;
  tendencia_id: string | null;
  datos: DatosVideo | DatosPublicacion | DatosIdeas;
  prendas: PrendaPieza[];
  estado: 'borrador' | 'aprobada' | 'descartada' | 'publicada';
  created_at: string;
}

export interface TandaVista {
  id: string;
  resumen: string | null;
  notas: string[] | null;
  error: string | null;
  created_at: string;
  datos: {
    analisis_propio: string | null;
    seguidores: number | null;
    propias: { url: string; formato: string; texto: string; vistas: number | null; likes: number | null; puntaje: number }[];
  } | null;
}

export interface GanchoVista {
  id: string;
  texto: string;
  formato: string | null;
  fuente_url: string | null;
}

export interface CuentaDescubierta {
  id: string;
  store_id: string;
  usuario: string;
  motivo: string | null;
  puntaje: number | null;
  publicaciones: number | null;
  ejemplo_url: string | null;
}

export interface TendenciaVista {
  id: string;
  cuenta: string;
  url: string;
  formato: string | null;
  puntaje: number | null;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  analisis: { por_que: string; gancho: string; formato: string } | null;
  publicado_at: string | null;
  origen?: string | null;
}

const ICONO: Record<PiezaVista['tipo'], string> = {
  video: '🎥 Video',
  carrusel: '🖼️ Carrusel',
  meme: '😂 Meme',
  historia: '📱 Historia',
  ideas: '💡 Ideas rápidas',
};

type Pestana = 'borrador' | 'aprobada' | 'publicada';

// ── Pantalla ────────────────────────────────────────────────────────────

export function OficinaContenido({
  piezas,
  tandas,
  tendencias,
  ganchos,
  cuentas,
  referentes,
  firma,
}: {
  piezas: PiezaVista[];
  tandas: TandaVista[];
  tendencias: TendenciaVista[];
  ganchos: GanchoVista[];
  cuentas: CuentaDescubierta[];
  referentes: string[];
  firma: string;
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>('borrador');

  const tendenciaPorId = useMemo(() => new Map(tendencias.map((t) => [t.id, t])), [tendencias]);
  const visibles = piezas.filter((p) => p.estado === pestana);
  const cuenta = (e: Pestana) => piezas.filter((p) => p.estado === e).length;
  const ultima = tandas[0];

  async function crearAhora() {
    setOcupado('ahora');
    mostrar('Tus agentes están trabajando… tarda 1 o 2 minutos');
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke('oficina-contenido', { body: { tipo: 'ahora' } });
    setOcupado(null);
    const res = (data ?? {}) as { ok?: boolean; error?: string; piezas?: number };
    if (error || !res.ok) mostrar(res.error ?? 'No se pudo crear. Intenta de nuevo.');
    else {
      vibrar();
      mostrar(`Listo: ${res.piezas} piezas nuevas`);
      setPestana('borrador');
    }
    router.refresh();
  }

  async function explorar() {
    setOcupado('explorar');
    mostrar('Buscando cuentas nuevas por hashtags… tarda 1 o 2 minutos');
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke('oficina-contenido', { body: { tipo: 'explorar' } });
    setOcupado(null);
    const res = (data ?? {}) as { ok?: boolean; error?: string; cuentas?: number; virales?: number };
    if (error || !res.ok) mostrar(res.error ?? 'No se pudo buscar. Intenta de nuevo.');
    else {
      vibrar();
      mostrar(`Listo: ${res.cuentas ?? 0} cuentas sugeridas y ${res.virales ?? 0} virales nuevos`);
    }
    router.refresh();
  }

  async function decidirCuenta(c: CuentaDescubierta, agregar: boolean) {
    setOcupado(c.id);
    const supabase = createClient();
    if (agregar) {
      const nuevos = [...new Set([...referentes, c.usuario])];
      const { error } = await supabase.from('ajustes_contenido').update({ referentes: nuevos }).eq('store_id', c.store_id);
      if (error) {
        setOcupado(null);
        return mostrar('No se pudo agregar');
      }
    }
    await supabase
      .from('cuentas_descubiertas')
      .update({ estado: agregar ? 'agregada' : 'descartada', updated_at: new Date().toISOString() })
      .eq('id', c.id);
    setOcupado(null);
    vibrar();
    mostrar(agregar ? `@${c.usuario} agregada a tus referentes` : 'Listo, no la vuelvo a sugerir');
    router.refresh();
  }

  async function pedir(tipo: 'ideas' | 'vendidas_y_resenas') {
    setOcupado(tipo);
    mostrar(tipo === 'ideas' ? 'Pensando 10 ideas…' : 'Buscando vendidas y reseñas de clientes…');
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke('oficina-contenido', { body: { tipo } });
    setOcupado(null);
    const res = (data ?? {}) as { ok?: boolean; error?: string; vendidas?: number; resenas?: number; nota?: string };
    if (error || !res.ok) mostrar(res.error ?? 'No se pudo. Intenta de nuevo.');
    else {
      vibrar();
      if (tipo === 'ideas') mostrar('Listo: 10 ideas nuevas arriba');
      else
        mostrar(
          res.vendidas || res.resenas
            ? `Listo: ${res.vendidas ?? 0} vendidas y ${res.resenas ?? 0} reseñas`
            : (res.nota ?? 'No hay nada nuevo por ahora'),
        );
      setPestana('borrador');
    }
    router.refresh();
  }

  async function borrarGancho(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from('ganchos_contenido').delete().eq('id', id);
    if (error) return mostrar('No se pudo borrar');
    router.refresh();
  }

  async function cambiarEstado(p: PiezaVista, estado: PiezaVista['estado']) {
    setOcupado(p.id);
    const supabase = createClient();
    const { error } = await supabase
      .from('piezas_contenido')
      .update({ estado, decidido_at: new Date().toISOString() })
      .eq('id', p.id);
    setOcupado(null);
    if (error) return mostrar('No se pudo guardar');
    vibrar();
    mostrar(
      estado === 'aprobada' ? 'Aprobada ✅' : estado === 'publicada' ? 'Marcada como publicada' : 'Descartada',
    );
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void crearAhora()}
        disabled={ocupado !== null}
        className="tap mt-4 w-full rounded-[--radius-control] bg-ink px-4 py-2.5 text-label font-semibold text-bg disabled:opacity-50"
      >
        {ocupado === 'ahora' ? 'Trabajando…' : '✨ Crear contenido ahora'}
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void pedir('ideas')}
          disabled={ocupado !== null}
          className="tap rounded-[--radius-control] border border-line bg-surface px-3 py-2 text-label font-medium disabled:opacity-50"
        >
          {ocupado === 'ideas' ? 'Pensando…' : '💡 Dame 10 ideas'}
        </button>
        <button
          type="button"
          onClick={() => void pedir('vendidas_y_resenas')}
          disabled={ocupado !== null}
          className="tap rounded-[--radius-control] border border-line bg-surface px-3 py-2 text-label font-medium disabled:opacity-50"
        >
          {ocupado === 'vendidas_y_resenas' ? 'Buscando…' : '🔄 Vendidas y reseñas'}
        </button>
      </div>

      {ultima && (
        <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
          <p className="text-caption text-muted">
            Última tanda ·{' '}
            {new Date(ultima.created_at).toLocaleString('es-PE', {
              timeZone: 'America/Lima',
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          {ultima.error ? (
            <p className="mt-1 text-label">⚠️ {ultima.error}</p>
          ) : (
            <p className="mt-1 whitespace-pre-line text-label">{ultima.resumen}</p>
          )}
          {ultima.datos?.analisis_propio && (
            <p className="mt-2 text-label">
              📊 <b>Tu analista:</b> {ultima.datos.analisis_propio}
            </p>
          )}
          {(ultima.notas ?? []).map((n) => (
            <p key={n} className="mt-2 text-caption text-muted">
              ℹ️ {n}
            </p>
          ))}
        </section>
      )}

      <nav className="mt-5 grid grid-cols-3 gap-2">
        {(
          [
            ['borrador', 'Por revisar'],
            ['aprobada', 'Aprobadas'],
            ['publicada', 'Publicadas'],
          ] as [Pestana, string][]
        ).map(([clave, etiqueta]) => (
          <button
            key={clave}
            type="button"
            onClick={() => setPestana(clave)}
            className={`tap rounded-[--radius-control] border px-2 py-2 text-label ${
              pestana === clave ? 'border-ink bg-ink text-bg' : 'border-line bg-surface'
            }`}
          >
            {etiqueta} ({cuenta(clave)})
          </button>
        ))}
      </nav>

      {!visibles.length && (
        <p className="mt-8 text-center text-muted">
          {pestana === 'borrador'
            ? 'No hay piezas por revisar. Toca «Crear contenido ahora» o espera la próxima tanda.'
            : 'Todavía no hay piezas aquí.'}
        </p>
      )}

      <div className="mt-4 space-y-4">
        {visibles.map((p) => (
          <Pieza
            key={p.id}
            pieza={p}
            firma={firma}
            tendencia={p.tendencia_id ? tendenciaPorId.get(p.tendencia_id) : undefined}
            ocupado={ocupado}
            cambiarEstado={cambiarEstado}
          />
        ))}
      </div>

      {ultima?.datos?.propias?.length ? (
        <details className="mt-8 rounded-[--radius-card] border border-line bg-surface p-4">
          <summary className="tap cursor-pointer font-medium">
            📊 Tus publicaciones, de la mejor a la peor
            {ultima.datos.seguidores ? ` · ${ultima.datos.seguidores.toLocaleString('es-PE')} seguidores` : ''}
          </summary>
          <ul className="mt-3 space-y-2">
            {ultima.datos.propias.map((x) => (
              <li key={x.url} className="text-label">
                <a href={x.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                  {x.formato}
                </a>
                <span className="text-muted">
                  {' '}
                  · {x.puntaje}× lo normal
                  {x.vistas ? ` · ${x.vistas.toLocaleString('es-PE')} vistas` : ''}
                  {x.likes ? ` · ${x.likes} likes` : ''}
                </span>
                <p className="truncate text-caption text-muted">{x.texto}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <section className="mt-8 rounded-[--radius-card] border border-line bg-surface p-4">
        <h2 className="font-medium">🔭 Cuentas que quizá no conoces</h2>
        <p className="mt-1 text-caption text-muted">
          Cada lunes tu explorador busca en #{'ropaamericana'}, #{'vintageperu'} y otros hashtags del nicho. Sus virales
          entran solos a la tanda; si una cuenta te gusta, agrégala a tus referentes para seguirla siempre.
        </p>
        {cuentas.length > 0 && (
          <ul className="mt-3 space-y-3">
            {cuentas.map((c) => (
              <li key={c.id} className="rounded-md bg-bg p-3 text-label">
                <a
                  href={`https://instagram.com/${c.usuario}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline"
                >
                  @{c.usuario}
                </a>
                {c.puntaje ? <span className="text-caption text-muted"> · su mejor post rindió {c.puntaje}×</span> : null}
                {c.motivo && <p className="mt-0.5">{c.motivo}</p>}
                {c.ejemplo_url && (
                  <a href={c.ejemplo_url} target="_blank" rel="noopener noreferrer" className="text-caption text-muted underline">
                    Ver su publicación más fuerte
                  </a>
                )}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={ocupado !== null}
                    onClick={() => void decidirCuenta(c, true)}
                    className="tap rounded-[--radius-control] bg-ink px-3 py-1.5 text-label font-semibold text-bg disabled:opacity-50"
                  >
                    ➕ Agregar a referentes
                  </button>
                  <button
                    type="button"
                    disabled={ocupado !== null}
                    onClick={() => void decidirCuenta(c, false)}
                    className="tap rounded-[--radius-control] border border-line px-3 py-1.5 text-label disabled:opacity-50"
                  >
                    ✋ No me interesa
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => void explorar()}
          disabled={ocupado !== null}
          className="tap mt-3 w-full rounded-[--radius-control] border border-line px-3 py-2 text-label font-medium disabled:opacity-50"
        >
          {ocupado === 'explorar' ? 'Buscando…' : '🔭 Buscar cuentas nuevas ahora'}
        </button>
        <p className="mt-2 text-caption text-muted">Tus referentes: {referentes.map((r) => `@${r}`).join(', ')}</p>
      </section>

      <details className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
        <summary className="tap cursor-pointer font-medium">🎙️ Banco de ganchos ({ganchos.length})</summary>
        {!ganchos.length ? (
          <p className="mt-2 text-caption text-muted">
            Se llena solo cuando el cazador encuentra virales en tus referentes.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {ganchos.map((g) => (
              <li key={g.id} className="flex items-start gap-2 text-label">
                <span className="flex-1">
                  «{g.texto}»
                  {g.fuente_url && (
                    <a href={g.fuente_url} target="_blank" rel="noopener noreferrer" className="ml-1 text-caption text-muted underline">
                      ver
                    </a>
                  )}
                </span>
                <Copiar texto={g.texto} etiqueta="Copiar" />
                <button
                  type="button"
                  onClick={() => void borrarGancho(g.id)}
                  aria-label="Borrar gancho"
                  className="tap px-1 text-muted"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>

      {tendencias.length > 0 && (
        <details className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
          <summary className="tap cursor-pointer font-medium">🕵️ Lo viral en tus referentes ({tendencias.length})</summary>
          <ul className="mt-3 space-y-3">
            {tendencias.map((t) => (
              <li key={t.id} className="text-label">
                <a href={t.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                  @{t.cuenta} · {t.formato ?? 'publicación'}
                </a>
                {t.origen === 'explorador' && <span className="text-caption"> 🔭 nueva</span>}
                <span className="text-muted">
                  {' '}
                  · rindió {t.puntaje ?? '—'}× lo normal
                  {t.vistas ? ` · ${t.vistas.toLocaleString('es-PE')} vistas` : ''}
                </span>
                {t.analisis && (
                  <p className="mt-0.5 text-caption text-muted">
                    {t.analisis.por_que} <b>Formato:</b> {t.analisis.formato}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

// ── Una pieza ───────────────────────────────────────────────────────────

function Pieza({
  pieza: p,
  firma,
  tendencia,
  ocupado,
  cambiarEstado,
}: {
  pieza: PiezaVista;
  firma: string;
  tendencia?: TendenciaVista;
  ocupado: string | null;
  cambiarEstado: (p: PiezaVista, e: PiezaVista['estado']) => void;
}) {
  return (
    <article className="rounded-[--radius-card] border border-line bg-surface p-4">
      <p className="text-caption font-medium uppercase tracking-wide text-muted">{ICONO[p.tipo]}</p>
      <h2 className="mt-0.5 text-[1.05rem] font-semibold leading-snug">{p.titulo}</h2>
      {tendencia && (
        <p className="mt-1 text-caption text-muted">
          Inspirado en{' '}
          <a href={tendencia.url} target="_blank" rel="noopener noreferrer" className="underline">
            @{tendencia.cuenta}
          </a>
          {tendencia.analisis ? ` — ${tendencia.analisis.formato}` : ''}
        </p>
      )}

      {p.tipo === 'video' ? (
        <Video datos={p.datos as DatosVideo} prendas={p.prendas} />
      ) : p.tipo === 'ideas' ? (
        <Ideas datos={p.datos as DatosIdeas} prendas={p.prendas} />
      ) : (
        <Publicacion pieza={p} firma={firma} />
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        {p.tipo === 'ideas' && p.estado === 'borrador' && (
          <button
            type="button"
            disabled={ocupado !== null}
            onClick={() => cambiarEstado(p, 'descartada')}
            className="tap col-span-2 rounded-[--radius-control] border border-line px-3 py-2 text-label disabled:opacity-50"
          >
            👌 Ya las vi, quitar
          </button>
        )}
        {p.tipo !== 'ideas' && p.estado === 'borrador' && (
          <>
            <button
              type="button"
              disabled={ocupado !== null}
              onClick={() => cambiarEstado(p, 'aprobada')}
              className="tap rounded-[--radius-control] bg-ink px-3 py-2 text-label font-semibold text-bg disabled:opacity-50"
            >
              ✅ Aprobar
            </button>
            <button
              type="button"
              disabled={ocupado !== null}
              onClick={() => cambiarEstado(p, 'descartada')}
              className="tap rounded-[--radius-control] border border-line px-3 py-2 text-label disabled:opacity-50"
            >
              ✋ Descartar
            </button>
          </>
        )}
        {p.estado === 'aprobada' && (
          <button
            type="button"
            disabled={ocupado !== null}
            onClick={() => cambiarEstado(p, 'publicada')}
            className="tap col-span-2 rounded-[--radius-control] bg-ink px-3 py-2 text-label font-semibold text-bg disabled:opacity-50"
          >
            📤 Ya la publiqué
          </button>
        )}
      </div>
    </article>
  );
}

function Copiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const { mostrar } = useToast();
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(texto).then(
          () => mostrar('Copiado'),
          () => mostrar('No se pudo copiar'),
        );
      }}
      className="tap rounded-full border border-line px-2.5 py-0.5 text-caption"
    >
      📋 {etiqueta}
    </button>
  );
}

function Miniaturas({ prendas }: { prendas: PrendaPieza[] }) {
  if (!prendas.length) return null;
  return (
    <div className="mt-3 flex gap-2 overflow-x-auto">
      {prendas.map((pr) => (
        <a key={pr.code} href={`/prenda/${pr.code}`} className="w-20 shrink-0 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={pr.foto_mediana ?? pr.foto ?? ''}
            alt={pr.code}
            className="aspect-[3/4] w-20 rounded-md bg-line object-cover"
          />
          <span className="text-[0.7rem] text-muted">
            #{Number(pr.code.replace(/\D/g, ''))} · S/{pr.precio}
          </span>
        </a>
      ))}
    </div>
  );
}

function Video({ datos: d, prendas }: { datos: DatosVideo; prendas: PrendaPieza[] }) {
  const hashtags = d.hashtags.map((h) => `#${h.replace(/^#/, '')}`).join(' ');
  return (
    <div className="mt-3 space-y-3 text-label">
      <p>
        <b>Gancho:</b> {d.gancho}
      </p>
      <div>
        <b>Tomas para grabar:</b>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          {d.tomas.map((t, n) => (
            <li key={n}>{t}</li>
          ))}
        </ol>
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <b>🎙️ Voz en off</b>
          <Copiar texto={d.voz_en_off} etiqueta="Copiar" />
        </div>
        <p className="mt-1 whitespace-pre-line rounded-md bg-bg p-2">{d.voz_en_off}</p>
      </div>
      {d.texto_pantalla.length > 0 && (
        <p>
          <b>Texto en pantalla:</b> {d.texto_pantalla.join(' → ')}
        </p>
      )}
      <p>
        <b>🎵 Audio:</b> {d.audio}
      </p>
      <div className="flex flex-wrap gap-2">
        <Copiar texto={`${d.caption_instagram}\n\n${hashtags}`} etiqueta="Caption Instagram" />
        <Copiar texto={`${d.caption_tiktok}\n\n${hashtags}`} etiqueta="Caption TikTok" />
      </div>
      <Miniaturas prendas={prendas} />
    </div>
  );
}

function Ideas({ datos: d, prendas }: { datos: DatosIdeas; prendas: PrendaPieza[] }) {
  const porCodigo = new Map(prendas.map((x) => [x.code, x]));
  const icono: Record<string, string> = { video: '🎥', carrusel: '🖼️', meme: '😂', historia: '📱' };
  return (
    <ol className="mt-3 space-y-3 text-label">
      {d.ideas.map((i, n) => (
        <li key={n} className="rounded-md bg-bg p-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">
              {n + 1}. {icono[i.formato] ?? '✨'} «{i.gancho}»
            </p>
            <Copiar texto={i.gancho} etiqueta="Copiar" />
          </div>
          <p className="mt-0.5">{i.idea}</p>
          {i.prendas.length > 0 && (
            <Miniaturas prendas={i.prendas.map((c) => porCodigo.get(c)).filter((x): x is PrendaPieza => Boolean(x))} />
          )}
        </li>
      ))}
    </ol>
  );
}

// ── Publicaciones: se arman en el celular con las fotos reales ──────────

const COLORES = { fondo: '#F4EFE6', tinta: '#151515', acento: '#8C2F1F', suave: '#6B645B' };
const LETRA = '-apple-system, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';

function cargarImagen(urls: (string | null)[]): Promise<HTMLImageElement | null> {
  const lista = urls.filter((u): u is string => Boolean(u));
  return new Promise((resolver) => {
    const intentar = (n: number) => {
      if (n >= lista.length) return resolver(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolver(img);
      img.onerror = () => intentar(n + 1);
      img.src = lista[n]!;
    };
    intentar(0);
  });
}

/** Pinta la imagen cubriendo el recuadro (como object-fit: cover). */
function cubrir(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const escala = Math.max(w / img.width, h / img.height);
  const sw = w / escala;
  const sh = h / escala;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2.6, sw, sh, x, y, w, h);
}

function partirTexto(ctx: CanvasRenderingContext2D, texto: string, ancho: number) {
  const lineas: string[] = [];
  for (const parrafo of texto.split('\n')) {
    let linea = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (ctx.measureText(prueba).width > ancho && linea) {
        lineas.push(linea);
        linea = palabra;
      } else linea = prueba;
    }
    lineas.push(linea);
  }
  return lineas;
}

/** Escribe el texto achicando la letra hasta que entre en el alto disponible. */
function escribir(
  ctx: CanvasRenderingContext2D,
  texto: string,
  x: number,
  y: number,
  ancho: number,
  alto: number,
  opciones: { tamano: number; peso?: number; color: string; alinear?: CanvasTextAlign; centrarVertical?: boolean },
) {
  let tamano = opciones.tamano;
  let lineas: string[] = [];
  for (; tamano >= 28; tamano -= 4) {
    ctx.font = `${opciones.peso ?? 800} ${tamano}px ${LETRA}`;
    lineas = partirTexto(ctx, texto, ancho);
    if (lineas.length * tamano * 1.18 <= alto) break;
  }
  const altoTexto = lineas.length * tamano * 1.18;
  let cursor = opciones.centrarVertical ? y + (alto - altoTexto) / 2 : y;
  ctx.fillStyle = opciones.color;
  ctx.textAlign = opciones.alinear ?? 'left';
  ctx.textBaseline = 'top';
  const xTexto = opciones.alinear === 'center' ? x + ancho / 2 : opciones.alinear === 'right' ? x + ancho : x;
  for (const l of lineas) {
    ctx.fillText(l, xTexto, cursor);
    cursor += tamano * 1.18;
  }
}

function datoPrenda(p: PrendaPieza) {
  return [p.marca, p.talla ? `Talla ${p.talla}` : null, `S/${p.precio}`].filter(Boolean).join(' · ');
}

/** Sello rojo inclinado, como de tampón. */
function sello(ctx: CanvasRenderingContext2D, texto: string, cx: number, cy: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.21);
  ctx.font = `900 150px ${LETRA}`;
  const ancho = ctx.measureText(texto).width + 90;
  ctx.fillStyle = 'rgba(176, 28, 28, 0.88)';
  ctx.beginPath();
  ctx.roundRect(-ancho / 2, -110, ancho, 220, 28);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(-ancho / 2 + 18, -92, ancho - 36, 184, 18);
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, 0, 8);
  ctx.restore();
}

/** Historia de reseña: foto del cliente enmarcada y su comentario. */
async function dibujarResena(d: DatosPublicacion, firma: string) {
  const W = 1080;
  const H = 1920;
  const lienzo = document.createElement('canvas');
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = COLORES.fondo;
  ctx.fillRect(0, 0, W, H);
  const img = d.foto ? await cargarImagen([d.foto]) : null;

  escribir(ctx, 'Les llegó y les encantó 🤎', 80, 150, W - 160, 120, {
    tamano: 72,
    color: COLORES.tinta,
    alinear: 'center',
  });
  let y = 320;
  if (img) {
    const ancho = W - 200;
    const alto = Math.min(900, Math.round((ancho * img.height) / img.width));
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 40;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(100 - 18, y - 18, ancho + 36, alto + 36);
    ctx.restore();
    cubrir(ctx, img, 100, y, ancho, alto);
    y += alto + 90;
  } else {
    y = 600;
  }
  if (d.cita) {
    escribir(ctx, `“${d.cita}”`, 100, y, W - 200, Math.max(220, 1640 - y - 160), {
      tamano: img ? 60 : 84,
      peso: 700,
      color: COLORES.tinta,
      alinear: 'center',
    });
  }
  escribir(ctx, `⭐⭐⭐⭐⭐  ${d.ciudad ? `Cliente de ${d.ciudad}` : 'Cliente feliz'}`, 80, 1650, W - 160, 60, {
    tamano: 40,
    peso: 600,
    color: COLORES.acento,
    alinear: 'center',
  });
  escribir(ctx, 'Envíos a todo el Perú · grupo VIP en la bio', 80, 1740, W - 160, 50, {
    tamano: 34,
    peso: 600,
    color: COLORES.suave,
    alinear: 'center',
  });
  if (firma) escribir(ctx, firma, 80, 1810, W - 160, 50, { tamano: 32, peso: 600, color: COLORES.suave, alinear: 'center' });
  return lienzo.toDataURL('image/png');
}

async function dibujarDiapositiva(
  tipo: PiezaVista['tipo'],
  diap: { texto: string; prenda: string },
  prenda: PrendaPieza | undefined,
  usuario: string,
  datos?: DatosPublicacion,
): Promise<string> {
  if (datos?.sello === 'resena') return dibujarResena(datos, usuario ? `@${usuario.replace(/^@/, '')}` : '');
  const W = 1080;
  const H = tipo === 'historia' ? 1920 : 1350;
  const lienzo = document.createElement('canvas');
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = COLORES.fondo;
  ctx.fillRect(0, 0, W, H);
  const img = prenda ? await cargarImagen([prenda.foto, prenda.foto_mediana]) : null;
  const firma = usuario ? `@${usuario.replace(/^@/, '')}` : '';

  if (tipo === 'historia') {
    if (img) {
      cubrir(ctx, img, 0, 0, W, H);
      const sombra = ctx.createLinearGradient(0, H * 0.45, 0, H);
      sombra.addColorStop(0, 'rgba(0,0,0,0)');
      sombra.addColorStop(1, 'rgba(0,0,0,0.78)');
      ctx.fillStyle = sombra;
      ctx.fillRect(0, H * 0.45, W, H * 0.55);
    }
    if (datos?.sello === 'vendida') sello(ctx, 'VENDIDA', W / 2, img ? 760 : 380);
    const color = img ? '#FFFFFF' : COLORES.tinta;
    escribir(ctx, diap.texto, 80, img ? 1250 : 500, W - 160, img ? 330 : 700, {
      tamano: 96,
      color,
      centrarVertical: !img,
      alinear: img ? 'left' : 'center',
    });
    if (prenda) escribir(ctx, datoPrenda(prenda), 80, 1600, W - 160, 70, { tamano: 46, peso: 600, color });
    escribir(
      ctx,
      datos?.sello === 'vendida' ? 'Lo nuevo sale primero en el grupo VIP 👉 link en la bio' : 'Únete al grupo VIP 👉 link en la bio',
      80,
      1720,
      W - 160,
      60,
      { tamano: 38, peso: 600, color },
    );
    if (firma) escribir(ctx, firma, 80, 1810, W - 160, 50, { tamano: 32, peso: 600, color, alinear: 'left' });
  } else if (tipo === 'meme') {
    // Estilo «tuit»: texto arriba sobre fondo claro y la foto abajo.
    const altoTexto = img ? 380 : H - 300;
    escribir(ctx, diap.texto, 80, 90, W - 160, altoTexto, {
      tamano: img ? 64 : 92,
      peso: 700,
      color: COLORES.tinta,
      centrarVertical: !img,
      alinear: img ? 'left' : 'center',
    });
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(80, 500, W - 160, H - 620, 36);
      ctx.clip();
      cubrir(ctx, img, 80, 500, W - 160, H - 620);
      ctx.restore();
    }
    escribir(ctx, firma, 80, H - 90, W - 160, 50, { tamano: 34, peso: 600, color: COLORES.suave });
  } else if (img) {
    // Carrusel con prenda: foto arriba, franja con el texto y los datos abajo.
    cubrir(ctx, img, 0, 0, W, 1030);
    ctx.fillStyle = COLORES.fondo;
    ctx.fillRect(0, 1030, W, H - 1030);
    escribir(ctx, diap.texto, 70, 1065, W - 140, 150, { tamano: 60, color: COLORES.tinta });
    if (prenda) {
      escribir(ctx, datoPrenda(prenda), 70, 1235, W - 340, 60, { tamano: 40, peso: 600, color: COLORES.acento });
    }
    escribir(ctx, firma, 70, 1295, W - 140, 40, { tamano: 28, peso: 600, color: COLORES.suave, alinear: 'right' });
  } else {
    // Carrusel solo texto (portada o cierre).
    escribir(ctx, diap.texto, 100, 150, W - 200, H - 400, {
      tamano: 110,
      color: COLORES.tinta,
      alinear: 'center',
      centrarVertical: true,
    });
    escribir(ctx, firma, 100, H - 150, W - 200, 60, { tamano: 40, peso: 600, color: COLORES.acento, alinear: 'center' });
  }
  return lienzo.toDataURL('image/png');
}

function Publicacion({ pieza: p, firma }: { pieza: PiezaVista; firma: string }) {
  const d = p.datos as DatosPublicacion;
  const { mostrar } = useToast();
  const [imagenes, setImagenes] = useState<string[]>([]);
  const porCodigo = useMemo(() => new Map(p.prendas.map((x) => [x.code, x])), [p.prendas]);

  useEffect(() => {
    let vivo = true;
    void Promise.all(
      d.diapositivas.map((diap) => dibujarDiapositiva(p.tipo, diap, porCodigo.get(diap.prenda), firma, d)),
    ).then((urls) => vivo && setImagenes(urls));
    return () => {
      vivo = false;
    };
  }, [d, p.tipo, porCodigo, firma]);

  async function guardar() {
    const nombre = p.titulo.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40);
    const archivos = await Promise.all(
      imagenes.map(async (url, n) => {
        const blob = await (await fetch(url)).blob();
        return new File([blob], `${nombre}-${n + 1}.png`, { type: 'image/png' });
      }),
    );
    // En el celular: hoja de compartir → «Guardar imágenes». En la compu: descarga.
    if (navigator.canShare?.({ files: archivos })) {
      try {
        await navigator.share({ files: archivos });
        return;
      } catch {
        /* canceló: no pasa nada */
        return;
      }
    }
    for (const f of archivos) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    mostrar('Imágenes descargadas');
  }

  const hashtags = d.hashtags.map((h) => `#${h.replace(/^#/, '')}`).join(' ');
  const proporcion = p.tipo === 'historia' ? 'aspect-[9/16] w-40' : 'aspect-[4/5] w-56';

  return (
    <div className="mt-3">
      {d.aviso && <p className="mb-2 rounded-md bg-bg p-2 text-label">⚠️ {d.aviso}</p>}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {imagenes.length
          ? imagenes.map((url, n) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={n} src={url} alt={`Diapositiva ${n + 1}`} className={`${proporcion} shrink-0 rounded-md border border-line`} />
            ))
          : d.diapositivas.map((_, n) => (
              <div key={n} className={`${proporcion} shrink-0 animate-pulse rounded-md bg-line`} />
            ))}
      </div>
      <p className="mt-3 whitespace-pre-line text-label">{d.caption_instagram}</p>
      <p className="mt-1 text-caption text-muted">{hashtags}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!imagenes.length}
          onClick={() => void guardar()}
          className="tap rounded-full border border-line px-2.5 py-0.5 text-caption disabled:opacity-50"
        >
          ⬇️ Guardar {imagenes.length > 1 ? `${imagenes.length} imágenes` : 'imagen'}
        </button>
        <Copiar texto={`${d.caption_instagram}\n\n${hashtags}`} etiqueta="Caption" />
      </div>
      <Miniaturas prendas={p.prendas} />
    </div>
  );
}
