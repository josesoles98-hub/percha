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
  /**
   * Historias automáticas: «vendida», «disponible» (prenda a la venta), «resena»
   * (cliente contento) o «interaccion» (para que respondan o entren al grupo).
   */
  sello?: 'vendida' | 'disponible' | 'resena' | 'interaccion';
  /** Interacción: cuál de los cinco modelos y dónde está cada prenda en su foto (0–1000). */
  modelo?: 'cual' | 'precio' | 'talla' | 'comprar' | 'grupo';
  puntos?: Record<string, { x: number; y: number }>;
  /** Disponible: número corto (1050) y link a la página de la prenda con el botón «La quiero». */
  numero?: string;
  link?: string | null;
  /** Disponible: texto listo para el estado de WhatsApp (con el link). */
  texto_whatsapp?: string;
  /** Disponible: dónde está la prenda en la foto (0–1000) para la flecha a mano. */
  flecha?: { x: number; y: number; prenda: string; genero: 'm' | 'f' } | null;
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

  /** Guarda en la pieza el estado nuevo; al aprobar una historia sube su imagen para poder programarla. */
  async function guardarEstado(p: PiezaVista, estado: PiezaVista['estado']) {
    const supabase = createClient();
    const cambios: Record<string, unknown> = { estado, decidido_at: new Date().toISOString() };
    const listas = IMAGENES.get(p.id);
    if (estado === 'aprobada' && p.tipo !== 'ideas' && p.tipo !== 'video' && listas?.length) {
      const { data: fila } = await supabase.from('piezas_contenido').select('store_id, datos').eq('id', p.id).single();
      if (fila) {
        const urls: string[] = [];
        for (const [n, url] of listas.entries()) {
          const ruta = `${fila.store_id}/piezas/${p.id}-${n + 1}.jpg`;
          const blob = await (await fetch(url)).blob();
          const { error } = await supabase.storage.from('contenido').upload(ruta, blob, { contentType: 'image/jpeg', upsert: true });
          if (!error) urls.push(supabase.storage.from('contenido').getPublicUrl(ruta).data.publicUrl);
        }
        if (urls.length) cambios.datos = { ...(fila.datos as object), imagenes: urls };
      }
    }
    const { error } = await supabase.from('piezas_contenido').update(cambios).eq('id', p.id);
    return !error;
  }

  async function cambiarEstado(p: PiezaVista, estado: PiezaVista['estado']) {
    setOcupado(p.id);
    const ok = await guardarEstado(p, estado);
    setOcupado(null);
    if (!ok) return mostrar('No se pudo guardar');
    vibrar();
    mostrar(
      estado === 'aprobada' ? 'Aprobada ✅' : estado === 'publicada' ? 'Marcada como publicada' : 'Descartada',
    );
    router.refresh();
  }

  /** «Aprobar todas las historias» de un toque (pedido de la dueña 19/12). */
  async function aprobarHistorias() {
    const historias = visibles.filter((p) => p.tipo === 'historia');
    if (historias.some((p) => !IMAGENES.get(p.id)?.length)) return mostrar('Espera un segundo a que carguen las imágenes');
    setOcupado('todas');
    let bien = 0;
    for (const p of historias) if (await guardarEstado(p, 'aprobada')) bien++;
    setOcupado(null);
    vibrar();
    mostrar(`${bien} historias aprobadas ✅`);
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

      {pestana === 'borrador' && visibles.filter((p) => p.tipo === 'historia').length > 1 && (
        <button
          type="button"
          disabled={ocupado !== null}
          onClick={() => void aprobarHistorias()}
          className="tap mt-4 w-full rounded-[--radius-control] bg-ink px-3 py-3 text-label font-semibold text-bg disabled:opacity-50"
        >
          {ocupado === 'todas'
            ? 'Aprobando…'
            : `✅ Aprobar las ${visibles.filter((p) => p.tipo === 'historia').length} historias`}
        </button>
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

// Estilo editorial: papel cálido, tinta casi negra, serif para los títulos,
// mayúsculas espaciadas para los datos y fotos con poca saturación y grano
// suave (que no parezca hecho con IA). Nada de emojis dentro de las imágenes.
const COLORES = {
  papel: '#EEE9E0',
  tinta: '#1D1B18',
  gris: '#7B746A',
  linea: '#C9C1B4',
  crema: 'rgba(238, 233, 224, 0.94)',
};
const SERIF = 'ui-serif, "New York", "Iowan Old Style", Georgia, "Times New Roman", serif';
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const MARCA = 'AMERICAN VINTAGE CLUB';

/** Logo de cada marca (public/logos, bajados de Wikimedia Commons el 19/12). */
const LOGOS: [RegExp, string][] = [
  [/jordan/i, 'jordan'],
  [/nike/i, 'nike'],
  [/adidas/i, 'adidas'],
  [/under ?armou?r/i, 'under-armour'],
  [/champion/i, 'champion'],
  [/puma/i, 'puma'],
  [/fila/i, 'fila'],
  [/reebok/i, 'reebok'],
  [/asics/i, 'asics'],
  [/tommy|hilfiger/i, 'tommy-hilfiger'],
  [/lacoste/i, 'lacoste'],
  [/ralph lauren|polo by ralph/i, 'ralph-lauren'],
  [/calvin klein/i, 'calvin-klein'],
  [/columbia/i, 'columbia'],
  [/north face/i, 'the-north-face'],
  [/carhartt/i, 'carhartt'],
  [/harley/i, 'harley-davidson'],
  [/\bnfl\b/i, 'nfl'],
  [/\bnba\b/i, 'nba'],
  [/\bmlb\b/i, 'mlb'],
];

function logoDe(marca: string | null) {
  if (!marca) return null;
  const hallado = LOGOS.find(([re]) => re.test(marca));
  return hallado ? `/logos/${hallado[1]}.svg` : null;
}

/** Logo a color sobre una placa crema, alineado a la izquierda. Devuelve true si lo dibujó. */
async function ponerLogo(ctx: CanvasRenderingContext2D, marca: string | null, x: number, y: number) {
  const url = logoDe(marca);
  const img = url ? await cargarImagen([url]) : null;
  if (!img || !img.width || !img.height) return false;
  const maxW = 300;
  const maxH = 84;
  const escala = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * escala;
  const h = img.height * escala;
  const pad = 26;
  ctx.fillStyle = COLORES.crema;
  ctx.fillRect(x, y, w + pad * 2, maxH + pad * 2);
  ctx.drawImage(img, x + pad, y + pad + (maxH - h) / 2, w, h);
  return true;
}

/** Imágenes ya dibujadas de cada pieza (id → data URLs): las usa «Aprobar» para subirlas. */
const IMAGENES = new Map<string, string[]>();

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

/** Quita emojis: en una imagen elegante sobran (en el caption sí van). */
function sinEmojis(texto: string) {
  return texto
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️‍]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Pinta la foto cubriendo el recuadro y le da el tratamiento de la marca:
 * menos saturación, contraste suave, un toque cálido y grano fino. Se hace
 * píxel por píxel porque el filtro del canvas no funciona en todos los iPhone.
 */
function foto(ctx: CanvasRenderingContext2D, img: HTMLImageElement | HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const escala = Math.max(w / img.width, h / img.height);
  const sw = w / escala;
  const sh = h / escala;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) / 2.6;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  /** Lleva un punto de la foto original (0–1000) al lienzo. */
  const ubicar = (u: number, v: number) => ({
    x: x + ((u / 1000) * img.width - sx) * escala,
    y: y + ((v / 1000) * img.height - sy) * escala,
  });
  try {
    const datos = ctx.getImageData(x, y, w, h);
    const p = datos.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i]!;
      const g = p[i + 1]!;
      const b = p[i + 2]!;
      const gris = 0.299 * r + 0.587 * g + 0.114 * b;
      const grano = (Math.random() - 0.5) * 12;
      // 62 % del color, contraste 0,92, levantar negros y un toque cálido.
      const ajustar = (v: number, calido: number) =>
        Math.max(0, Math.min(255, ((gris + (v - gris) * 0.62 - 128) * 0.92 + 128) * 0.96 + 10 + calido + grano));
      p[i] = ajustar(r, 4);
      p[i + 1] = ajustar(g, 1);
      p[i + 2] = ajustar(b, -5);
    }
    ctx.putImageData(datos, x, y);
  } catch {
    /* si el navegador no deja leer la foto, queda sin tratamiento */
  }
  return ubicar;
}

const A_MANO = '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';

/**
 * Flecha blanca dibujada «a mano» (tipo Pinterest) que señala la prenda, con
 * una nota escrita al lado: «esta casaca / es la tuya». Va entre la etiqueta
 * de arriba y el logo, en el lado de la foto donde hay más espacio.
 */
function flechaAMano(
  ctx: CanvasRenderingContext2D,
  punto: { x: number; y: number },
  flecha: NonNullable<DatosPublicacion['flecha']>,
  W: number,
) {
  // Un azar fijo por prenda: la misma historia sale igual cada vez que se dibuja.
  let semilla = Math.round(flecha.x * 7 + flecha.y * 13) || 1;
  const azar = () => {
    semilla = (semilla * 16807) % 2147483647;
    return semilla / 2147483647 - 0.5;
  };
  const objetivo = { x: Math.min(W - 150, Math.max(150, punto.x)), y: Math.min(1020, Math.max(420, punto.y)) };
  const derecha = objetivo.x < W / 2; // la nota va al lado contrario de la prenda
  const lado = derecha ? 1 : -1;
  const centroNota = { x: derecha ? W - 250 : 250, y: Math.max(330, objetivo.y - 300) };

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // La nota, un poco inclinada.
  // Las comunes van fijas (la IA a veces se equivoca con «este/esta»).
  const f = /^(casaca|polera|camisa|chompa|chaqueta|camiseta|sudadera|chamarra|falda|bermuda)s?$/.test(flecha.prenda)
    ? true
    : /^(polo|hoodie|chaleco|short|pantal[oó]n|buzo|jean|cortaviento|blazer|saco|su[eé]ter)s?$/.test(flecha.prenda)
      ? false
      : flecha.genero === 'f';
  const lineas = [`${f ? 'esta' : 'este'} ${flecha.prenda}`, `es ${f ? 'la' : 'el'} ${f ? 'tuya' : 'tuyo'}`];
  let tamano = 92;
  ctx.font = `bold ${tamano}px ${A_MANO}`;
  const ancho = Math.max(...lineas.map((l) => ctx.measureText(l).width));
  if (ancho > 440) tamano = Math.floor((tamano * 440) / ancho);
  ctx.font = `bold ${tamano}px ${A_MANO}`;
  ctx.translate(centroNota.x, centroNota.y);
  ctx.rotate(-0.06 * lado);
  lineas.forEach((l, i) => ctx.fillText(l, i * 18 * lado, i * tamano * 1.05));
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // La flecha: curva desde debajo de la nota hasta el borde de la prenda.
  const inicio = { x: centroNota.x - lado * 40, y: centroNota.y + tamano * 1.05 + 70 };
  const punta = { x: objetivo.x + lado * 95, y: objetivo.y };
  const c1 = { x: inicio.x + lado * 30, y: inicio.y + (punta.y - inicio.y) * 0.75 + 40 };
  const c2 = { x: punta.x + lado * 150, y: punta.y + 60 };
  const puntos: { x: number; y: number }[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const u = 1 - t;
    puntos.push({
      x: u ** 3 * inicio.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * punta.x + azar() * 2.4,
      y: u ** 3 * inicio.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * punta.y + azar() * 2.4,
    });
  }
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  puntos.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  const fin = puntos[puntos.length - 1]!;
  const antes = puntos[puntos.length - 7]!;
  const angulo = Math.atan2(fin.y - antes.y, fin.x - antes.x);
  for (const giro of [2.55, -2.55]) {
    ctx.beginPath();
    ctx.moveTo(fin.x, fin.y);
    ctx.lineTo(fin.x + 58 * Math.cos(angulo + giro), fin.y + 58 * Math.sin(angulo + giro));
    ctx.stroke();
  }
  ctx.restore();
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

/** Escribe el texto achicando la letra hasta que entre. Devuelve dónde terminó. */
function escribir(
  ctx: CanvasRenderingContext2D,
  texto: string,
  x: number,
  y: number,
  ancho: number,
  alto: number,
  o: {
    tamano: number;
    color: string;
    familia?: string;
    peso?: number;
    italica?: boolean;
    alinear?: CanvasTextAlign;
    centrarVertical?: boolean;
    interlineado?: number;
  },
) {
  const inter = o.interlineado ?? 1.16;
  let tamano = o.tamano;
  let lineas: string[] = [];
  const fuente = (t: number) => `${o.italica ? 'italic ' : ''}${o.peso ?? 400} ${t}px ${o.familia ?? SERIF}`;
  for (; tamano >= 24; tamano -= 3) {
    ctx.font = fuente(tamano);
    lineas = partirTexto(ctx, texto, ancho);
    if (lineas.length * tamano * inter <= alto) break;
  }
  const altoTexto = lineas.length * tamano * inter;
  let cursor = o.centrarVertical ? y + (alto - altoTexto) / 2 : y;
  ctx.fillStyle = o.color;
  ctx.textAlign = o.alinear ?? 'left';
  ctx.textBaseline = 'top';
  const xTexto = o.alinear === 'center' ? x + ancho / 2 : o.alinear === 'right' ? x + ancho : x;
  for (const l of lineas) {
    ctx.fillText(l, xTexto, cursor);
    cursor += tamano * inter;
  }
  return cursor;
}

/** Mayúsculas con letras separadas (el detalle que da el aire «de revista»). */
function espaciado(
  ctx: CanvasRenderingContext2D,
  texto: string,
  x: number,
  y: number,
  o: { tamano: number; color: string; espacio?: number; alinear?: 'left' | 'center' | 'right'; peso?: number },
) {
  const t = texto.toUpperCase();
  const espacio = o.espacio ?? o.tamano * 0.28;
  ctx.font = `${o.peso ?? 500} ${o.tamano}px ${SANS}`;
  ctx.fillStyle = o.color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const letras = [...t];
  const ancho = letras.reduce((s, l) => s + ctx.measureText(l).width, 0) + espacio * (letras.length - 1);
  let cx = o.alinear === 'center' ? x - ancho / 2 : o.alinear === 'right' ? x - ancho : x;
  for (const l of letras) {
    ctx.fillText(l, cx, y);
    cx += ctx.measureText(l).width + espacio;
  }
  return ancho;
}

function linea(ctx: CanvasRenderingContext2D, x1: number, y: number, x2: number, color = COLORES.linea) {
  ctx.fillStyle = color;
  ctx.fillRect(x1, y, x2 - x1, 2);
}

function datosPrenda(p: PrendaPieza) {
  return [p.marca, p.talla ? `Talla ${p.talla}` : null].filter(Boolean).join('  ·  ');
}

function nuevoLienzo(alto: number) {
  const lienzo = document.createElement('canvas');
  lienzo.width = 1080;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = COLORES.papel;
  ctx.fillRect(0, 0, 1080, alto);
  return { lienzo, ctx };
}

/** Historia de reseña: foto del cliente con borde blanco y su comentario. */
async function dibujarResena(d: DatosPublicacion, firma: string) {
  const W = 1080;
  const { lienzo, ctx } = nuevoLienzo(1920);
  const img = d.foto ? await cargarImagen([d.foto]) : null;

  espaciado(ctx, MARCA, W / 2, 110, { tamano: 22, color: COLORES.gris, alinear: 'center' });
  escribir(ctx, 'Les llegó y les encantó', 90, 175, W - 180, 110, {
    tamano: 76,
    italica: true,
    color: COLORES.tinta,
    alinear: 'center',
  });
  let y = 330;
  if (img) {
    const ancho = W - 260;
    const alto = Math.min(860, Math.round((ancho * img.height) / img.width));
    ctx.fillStyle = '#FBF9F5';
    ctx.fillRect(130 - 22, y - 22, ancho + 44, alto + 44);
    foto(ctx, img, 130, y, ancho, alto);
    y += alto + 100;
  } else {
    y = 650;
  }
  if (d.cita) {
    escribir(ctx, `“${sinEmojis(d.cita)}”`, 120, y, W - 240, Math.max(220, 1600 - y - 140), {
      tamano: img ? 54 : 78,
      italica: true,
      color: COLORES.tinta,
      alinear: 'center',
      interlineado: 1.25,
    });
  }
  linea(ctx, W / 2 - 40, 1640, W / 2 + 40);
  espaciado(ctx, d.ciudad ? `Cliente de ${d.ciudad}` : 'Cliente AV', W / 2, 1675, {
    tamano: 24,
    color: COLORES.gris,
    alinear: 'center',
  });
  espaciado(ctx, 'Envíos a todo el Perú', W / 2, 1760, { tamano: 20, color: COLORES.gris, alinear: 'center' });
  if (firma) espaciado(ctx, firma, W / 2, 1810, { tamano: 20, color: COLORES.tinta, alinear: 'center' });
  return lienzo.toDataURL('image/jpeg', 0.92);
}

/** Recorta la foto a la proporción pedida, centrada en la prenda (punto 0–1000). */
function recortar(img: HTMLImageElement, punto: { x: number; y: number } | undefined, r: number, parte = 1) {
  let w = Math.min(img.width, img.height * r) * parte;
  let h = w / r;
  if (h > img.height) {
    h = img.height;
    w = h * r;
  }
  const px = ((punto?.x ?? 500) / 1000) * img.width;
  const py = ((punto?.y ?? 550) / 1000) * img.height;
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(w);
  lienzo.height = Math.round(h);
  const sx = Math.max(0, Math.min(img.width - w, px - w / 2));
  // La prenda queda un poco abajo del centro para que entre la cara.
  const sy = Math.max(0, Math.min(img.height - h, py - h * 0.62));
  lienzo.getContext('2d')!.drawImage(img, sx, sy, w, h, 0, 0, w, h);
  return lienzo;
}

/** Los cinco modelos que buscan respuesta o entrada al grupo (aprobados por el dueño el 21/12). */
async function dibujarInteraccion(d: DatosPublicacion, prendas: PrendaPieza[], firma: string) {
  const W = 1080;
  const H = 1920;
  const { lienzo, ctx } = nuevoLienzo(H);
  const titulo = sinEmojis(d.diapositivas[0]?.texto ?? '');
  const imagenes = await Promise.all(prendas.map((p) => cargarImagen([p.foto, p.foto_mediana])));
  const poner = (n: number, x: number, y: number, w: number, h: number, parte = 1) => {
    const img = imagenes[n];
    if (img) foto(ctx, recortar(img, d.puntos?.[prendas[n]!.code], w / h, parte), x, y, w, h);
  };
  const papel = { color: COLORES.tinta, italica: true, alinear: 'center' as const };
  const cabecera = (color: string) => espaciado(ctx, MARCA, W / 2, 110, { tamano: 22, color, alinear: 'center' });
  const recuadro = (arriba: string, abajo: string) => {
    ctx.fillStyle = COLORES.crema;
    ctx.fillRect(90, 1470, W - 180, 150);
    espaciado(ctx, arriba, W / 2, 1497, { tamano: 20, color: COLORES.gris, alinear: 'center' });
    escribir(ctx, abajo, 110, 1535, W - 220, 70, { tamano: 54, ...papel });
  };
  const pie = (color: string, y = 1725) => {
    if (firma) espaciado(ctx, firma, W / 2, y, { tamano: 20, color, alinear: 'center' });
  };

  if (d.modelo === 'cual') {
    cabecera(COLORES.gris);
    escribir(ctx, titulo, 90, 165, W - 180, 130, { tamano: 100, ...papel });
    prendas.slice(0, 2).forEach((p, n) => {
      const y = 330 + n * 650;
      poner(n, 60, y, 960, 620);
      ctx.fillStyle = COLORES.crema;
      ctx.fillRect(60, y, 130, 130);
      escribir(ctx, String(n + 1), 60, y + 18, 130, 105, { tamano: 88, ...papel });
      ctx.fillStyle = COLORES.papel;
      ctx.fillRect(60, y + 540, 960, 80);
      espaciado(ctx, datosPrenda(p), 90, y + 568, { tamano: 24, color: COLORES.tinta, espacio: 5 });
      escribir(ctx, `S/ ${p.precio}`, 90, y + 552, 900, 60, { tamano: 46, color: COLORES.tinta, alinear: 'right' });
    });
    escribir(ctx, 'Responde esta historia con 1 o 2', 90, 1635, W - 180, 70, { tamano: 54, ...papel });
    pie(COLORES.gris);
  } else if (d.modelo === 'talla') {
    cabecera(COLORES.gris);
    escribir(ctx, titulo, 90, 160, W - 180, 130, { tamano: 104, ...papel });
    prendas.slice(0, 4).forEach((p, n) => {
      const x = 60 + (n % 2) * 490;
      const y = 320 + Math.floor(n / 2) * 640;
      poner(n, x, y, 470, 500, 0.82);
      escribir(ctx, (p.marca ?? '').toUpperCase(), x, y + 518, 470, 28, {
        tamano: 24,
        peso: 500,
        familia: SANS,
        color: COLORES.tinta,
      });
      escribir(ctx, `S/ ${p.precio}`, x, y + 550, 470, 50, { tamano: 42, color: COLORES.tinta });
      escribir(ctx, `nº ${Number(p.code.replace(/\D/g, ''))}`, x, y + 554, 470, 50, {
        tamano: 34,
        italica: true,
        color: COLORES.gris,
        alinear: 'right',
      });
    });
    escribir(ctx, 'Escribe «quiero» y el número', 90, 1630, W - 180, 70, { tamano: 54, ...papel });
    pie(COLORES.gris);
  } else if (d.modelo === 'comprar') {
    cabecera(COLORES.gris);
    escribir(ctx, titulo, 90, 220, W - 180, 130, { tamano: 92, ...papel });
    const pasos = [
      ['Mándanos la captura', 'de la prenda que te gustó'],
      ['Sepárala con S/ 10', 'y queda reservada para ti'],
      ['Completa el pago', 'tienes hasta 5 días'],
      ['Recíbela por Shalom', 'enviamos a todo el Perú'],
    ] as const;
    pasos.forEach(([a, b], n) => {
      const y = 430 + n * 275;
      linea(ctx, 120, y, W - 120);
      escribir(ctx, String(n + 1), 120, y + 45, 150, 190, { tamano: 150, italica: true, color: COLORES.linea });
      escribir(ctx, a, 300, y + 62, 680, 80, { tamano: 62, color: COLORES.tinta });
      escribir(ctx, b, 300, y + 145, 680, 60, { tamano: 40, italica: true, color: COLORES.gris });
    });
    linea(ctx, 120, 1530, W - 120);
    escribir(ctx, 'WhatsApp 977 815 875', 90, 1590, W - 180, 80, { tamano: 58, ...papel });
    espaciado(ctx, 'Link en la bio', W / 2, 1690, { tamano: 22, color: COLORES.gris, alinear: 'center' });
  } else {
    // «precio» y «grupo»: foto completa con el texto abajo.
    poner(0, 0, 0, W, H);
    const velo = ctx.createLinearGradient(0, H * 0.42, 0, H);
    velo.addColorStop(0, 'rgba(22,20,17,0)');
    velo.addColorStop(1, 'rgba(22,20,17,0.75)');
    ctx.fillStyle = velo;
    ctx.fillRect(0, H * 0.42, W, H * 0.58);
    cabecera('rgba(255,255,255,0.92)');
    if (d.modelo === 'precio') {
      const p = prendas[0];
      await ponerLogo(ctx, p?.marca ?? null, 90, 1080);
      escribir(ctx, titulo, 90, 1245, W - 180, 120, { tamano: 88, italica: true, color: '#FFFFFF' });
      if (p) espaciado(ctx, datosPrenda(p), 90, 1385, { tamano: 26, color: '#FFFFFF' });
      recuadro('Adivina el precio', 'responde con tu número: S/ ___');
    } else {
      escribir(ctx, titulo, 90, 1130, W - 180, 270, { tamano: 100, italica: true, color: '#FFFFFF' });
      recuadro('Entrar es gratis', 'toca el link de nuestra bio');
    }
    pie('#FFFFFF', 1700);
  }
  return lienzo.toDataURL('image/jpeg', 0.92);
}

async function dibujarDiapositiva(
  tipo: PiezaVista['tipo'],
  diap: { texto: string; prenda: string },
  prenda: PrendaPieza | undefined,
  usuario: string,
  datos?: DatosPublicacion,
  prendas: PrendaPieza[] = [],
): Promise<string> {
  const firma = usuario ? `@${usuario.replace(/^@/, '')}` : '';
  if (datos?.sello === 'resena') return dibujarResena(datos, firma);
  if (datos?.sello === 'interaccion') return dibujarInteraccion(datos, prendas, firma);

  const W = 1080;
  const H = tipo === 'historia' ? 1920 : 1350;
  const { lienzo, ctx } = nuevoLienzo(H);
  const img = prenda ? await cargarImagen([prenda.foto, prenda.foto_mediana]) : null;
  const texto = sinEmojis(diap.texto);

  if (tipo === 'historia' && img) {
    const ubicar = foto(ctx, img, 0, 0, W, H);
    // Velo suave abajo para leer el texto, sin oscurecer la prenda.
    const velo = ctx.createLinearGradient(0, H * 0.5, 0, H);
    velo.addColorStop(0, 'rgba(22,20,17,0)');
    velo.addColorStop(1, 'rgba(22,20,17,0.62)');
    ctx.fillStyle = velo;
    ctx.fillRect(0, H * 0.5, W, H * 0.5);
    espaciado(ctx, MARCA, W / 2, 96, { tamano: 22, color: 'rgba(255,255,255,0.92)', alinear: 'center' });

    if (datos?.sello === 'vendida') {
      // Etiqueta arriba, bajo la marca: así no tapa la cara del modelo ni la prenda.
      ctx.fillStyle = COLORES.crema;
      ctx.fillRect(W / 2 - 230, 160, 460, 104);
      espaciado(ctx, 'Vendida', W / 2, 190, { tamano: 44, color: COLORES.tinta, alinear: 'center', espacio: 22, peso: 400 });
    }
    if (datos?.sello === 'disponible') {
      // Etiqueta de contorno fino (la de «vendida» es rellena): se lee como «a la venta».
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 210, 160, 420, 90);
      espaciado(ctx, 'Disponible', W / 2, 186, { tamano: 36, color: '#FFFFFF', alinear: 'center', espacio: 16, peso: 400 });
      if (datos.flecha) flechaAMano(ctx, ubicar(datos.flecha.x, datos.flecha.y), datos.flecha, W);
      await ponerLogo(ctx, prenda?.marca ?? null, 90, 1090);
      escribir(ctx, texto, 90, 1250, W - 180, 110, { tamano: 76, italica: true, color: '#FFFFFF' });
      if (prenda) {
        espaciado(ctx, datosPrenda(prenda), 90, 1390, { tamano: 26, color: 'rgba(255,255,255,0.92)' });
        escribir(ctx, `S/ ${prenda.precio}`, 90, 1378, W - 180, 60, { tamano: 44, color: '#FFFFFF', alinear: 'right' });
      }
      // Recuadro crema con lo que hay que escribir para pedirla.
      ctx.fillStyle = COLORES.crema;
      ctx.fillRect(90, 1470, W - 180, 150);
      espaciado(ctx, 'Pídela por WhatsApp', W / 2, 1497, { tamano: 20, color: COLORES.gris, alinear: 'center' });
      escribir(ctx, `escribe «quiero ${datos.numero ?? ''}»`, 110, 1535, W - 220, 70, {
        tamano: 54,
        italica: true,
        color: COLORES.tinta,
        alinear: 'center',
      });
      espaciado(ctx, 'Link en la bio · o responde esta historia', W / 2, 1680, {
        tamano: 20,
        color: 'rgba(255,255,255,0.9)',
        alinear: 'center',
      });
      if (firma) espaciado(ctx, firma, W / 2, 1730, { tamano: 20, color: 'rgba(255,255,255,0.75)', alinear: 'center' });
      return lienzo.toDataURL('image/jpeg', 0.92);
    }
    if (datos?.sello === 'vendida') await ponerLogo(ctx, prenda?.marca ?? null, 90, 1200);
    escribir(ctx, texto, 90, 1360, W - 180, 230, { tamano: 80, italica: true, color: '#FFFFFF' });
    if (prenda) {
      espaciado(ctx, datosPrenda(prenda), 90, 1620, { tamano: 24, color: 'rgba(255,255,255,0.9)' });
      escribir(ctx, `S/ ${prenda.precio}`, 90, 1612, W - 180, 60, { tamano: 40, color: '#FFFFFF', alinear: 'right' });
    }
    linea(ctx, 90, 1700, W - 90, 'rgba(255,255,255,0.45)');
    espaciado(
      ctx,
      datos?.sello === 'vendida' ? 'Lo nuevo sale primero en el grupo VIP' : 'Grupo VIP · link en la bio',
      90,
      1730,
      { tamano: 20, color: 'rgba(255,255,255,0.9)' },
    );
    if (firma) espaciado(ctx, firma, 90, 1775, { tamano: 20, color: 'rgba(255,255,255,0.75)' });
  } else if (tipo === 'meme') {
    espaciado(ctx, MARCA, 80, 80, { tamano: 20, color: COLORES.gris });
    if (img) {
      escribir(ctx, texto, 80, 140, W - 160, 330, { tamano: 58, color: COLORES.tinta, interlineado: 1.22 });
      foto(ctx, img, 80, 500, W - 160, H - 640);
    } else {
      escribir(ctx, texto, 110, 160, W - 220, H - 360, {
        tamano: 84,
        italica: true,
        color: COLORES.tinta,
        alinear: 'center',
        centrarVertical: true,
        interlineado: 1.22,
      });
    }
    linea(ctx, 80, H - 100, W - 80);
    if (firma) espaciado(ctx, firma, W - 80, H - 72, { tamano: 20, color: COLORES.gris, alinear: 'right' });
  } else if (img) {
    // Carrusel (o historia) con prenda: foto enmarcada en papel y pie de revista.
    const altoFoto = tipo === 'historia' ? 1420 : 960;
    foto(ctx, img, 60, 60, W - 120, altoFoto);
    const y = 60 + altoFoto + 42;
    escribir(ctx, texto, 60, y, W - 120, tipo === 'historia' ? 220 : 128, {
      tamano: tipo === 'historia' ? 72 : 56,
      color: COLORES.tinta,
      interlineado: 1.12,
    });
    const yDatos = H - 118;
    linea(ctx, 60, yDatos - 22, W - 60);
    if (prenda) {
      espaciado(ctx, datosPrenda(prenda), 60, yDatos + 6, { tamano: 22, color: COLORES.gris });
      escribir(ctx, `S/ ${prenda.precio}`, 60, yDatos - 4, W - 120, 50, {
        tamano: 40,
        italica: true,
        color: COLORES.tinta,
        alinear: 'right',
      });
    }
    espaciado(ctx, MARCA, 60, H - 50, { tamano: 16, color: COLORES.gris });
    if (firma) espaciado(ctx, firma, W - 60, H - 50, { tamano: 16, color: COLORES.gris, alinear: 'right' });
  } else {
    // Solo texto (portada, cierre o historia sin foto).
    espaciado(ctx, MARCA, W / 2, 110, { tamano: 22, color: COLORES.gris, alinear: 'center' });
    linea(ctx, W / 2 - 40, 170, W / 2 + 40);
    escribir(ctx, texto, 120, 240, W - 240, H - 520, {
      tamano: tipo === 'historia' ? 104 : 92,
      italica: true,
      color: COLORES.tinta,
      alinear: 'center',
      centrarVertical: true,
      interlineado: 1.18,
    });
    linea(ctx, W / 2 - 40, H - 190, W / 2 + 40);
    if (firma) espaciado(ctx, firma, W / 2, H - 150, { tamano: 22, color: COLORES.tinta, alinear: 'center' });
  }
  return lienzo.toDataURL('image/jpeg', 0.92);
}

function Publicacion({ pieza: p, firma }: { pieza: PiezaVista; firma: string }) {
  const d = p.datos as DatosPublicacion;
  const { mostrar } = useToast();
  const [imagenes, setImagenes] = useState<string[]>([]);
  const porCodigo = useMemo(() => new Map(p.prendas.map((x) => [x.code, x])), [p.prendas]);

  useEffect(() => {
    let vivo = true;
    void Promise.all(
      d.diapositivas.map((diap) => dibujarDiapositiva(p.tipo, diap, porCodigo.get(diap.prenda), firma, d, p.prendas)),
    ).then((urls) => {
      IMAGENES.set(p.id, urls);
      if (vivo) setImagenes(urls);
    });
    return () => {
      vivo = false;
    };
  }, [d, p.id, p.tipo, p.prendas, porCodigo, firma]);

  async function guardar() {
    const nombre = p.titulo.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40);
    const archivos = await Promise.all(
      imagenes.map(async (url, n) => {
        const blob = await (await fetch(url)).blob();
        return new File([blob], `${nombre}-${n + 1}.jpg`, { type: 'image/jpeg' });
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
        {d.texto_whatsapp && <Copiar texto={d.texto_whatsapp} etiqueta="Texto WhatsApp" />}
        {d.link && (
          <a
            href={d.link}
            target="_blank"
            rel="noreferrer"
            className="tap rounded-full border border-line px-2.5 py-0.5 text-caption"
          >
            🔗 Ver página de la prenda
          </a>
        )}
      </div>
      <Miniaturas prendas={p.prendas} />
    </div>
  );
}
