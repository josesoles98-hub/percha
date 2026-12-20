'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useToast } from '@/components/Toast';
import { isoDesdeLima, partesLima, type EstadoPost, type PostCanal } from '@/lib/canal';
import { createClient } from '@/lib/supabase/client';

export type PostVista = PostCanal & { final: string; foto: string | null; disponible: boolean };

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function nombreDia(dia: string) {
  const [a, m, d] = dia.split('-').map(Number);
  const f = new Date(a!, m! - 1, d!);
  return `${DIAS[f.getDay()]} ${d}/${m}`;
}

/** Texto como lo pinta WhatsApp: *negrita* y el link corto. */
function TextoWhatsApp({ texto, numero }: { texto: string; numero: string }) {
  const partes = texto.split(/(\*[^*\n]+\*|https:\/\/wa\.me\/\S+)/g);
  return (
    <>
      {partes.map((p, i) =>
        p.startsWith('https://wa.me/') ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="text-sky-700 underline">
            wa.me/{numero}
          </a>
        ) : p.startsWith('*') && p.endsWith('*') && p.length > 2 ? (
          <b key={i}>{p.slice(1, -1)}</b>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function chip(p: PostVista, estado: EstadoPost): [string, string] {
  if (p.resultado === 'publicado') return ['bg-sky-100 text-sky-800', 'Publicado ✓'];
  if (p.resultado === 'vendida') return ['bg-red-100 text-red-800', 'Vendida, no salió'];
  if (p.resultado === 'saltado') return ['bg-zinc-200 text-zinc-700', 'Se pasó la hora'];
  if (p.resultado === 'error') return ['bg-red-100 text-red-800', 'No se pudo publicar'];
  if (!p.disponible) return ['bg-red-100 text-red-800', 'Vendida: no saldrá'];
  if (estado === 'aprobado') return ['bg-green-100 text-green-800', 'Aprobado ✓'];
  if (estado === 'pausado') return ['bg-zinc-200 text-zinc-700', 'Pausado'];
  return ['bg-amber-100 text-amber-800', 'Falta tu OK'];
}

export function CanalPosts({
  posts,
  storeId,
  numero,
  canalIdInicial,
}: {
  posts: PostVista[];
  storeId: string;
  numero: string;
  canalIdInicial: string;
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [estados, setEstados] = useState<Record<string, EstadoPost>>(() =>
    Object.fromEntries(posts.map((p) => [p.id, p.estado])),
  );
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [verConexion, setVerConexion] = useState(false);
  const [canalId, setCanalId] = useState(canalIdInicial);

  const abiertos = posts.filter((p) => !p.resultado && p.disponible);
  const cuenta = (e: EstadoPost) => abiertos.filter((p) => estados[p.id] === e).length;
  const publicados = posts.filter((p) => p.resultado === 'publicado').length;

  async function cambiarEstado(ids: string[], estado: EstadoPost, mensaje: string) {
    const antes = { ...estados };
    setEstados((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, estado])) }));
    const { error } = await createClient().from('canal_posts').update({ estado }).in('id', ids);
    if (error) {
      setEstados(antes);
      mostrar('No se guardó, prueba otra vez');
    } else mostrar(mensaje);
  }

  async function guardarEdicion(p: PostVista, form: HTMLFormElement) {
    const d = new FormData(form);
    const dia = String(d.get('dia') ?? '');
    const hora = String(d.get('hora') ?? '');
    if (!dia || !hora) return mostrar('Falta el día o la hora');
    const cambios: Record<string, unknown> = { cuando: isoDesdeLima(dia, hora) };
    if (p.tipo === 'encuesta') {
      const opciones = String(d.get('opciones') ?? '')
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean);
      if (opciones.length < 2 || opciones.length > 12) return mostrar('La encuesta necesita de 2 a 12 opciones');
      cambios.titulo = String(d.get('titulo') ?? '').trim();
      cambios.opciones = opciones;
    } else {
      cambios.texto = String(d.get('texto') ?? '');
    }
    setOcupado(true);
    const { error } = await createClient().from('canal_posts').update(cambios).eq('id', p.id);
    setOcupado(false);
    if (error) return mostrar('No se guardó, prueba otra vez');
    setEditando(null);
    mostrar('Cambios guardados');
    router.refresh();
  }

  async function guardarCanal() {
    const valor = canalId.trim();
    if (valor && !/^\d{10,20}@newsletter$/.test(valor)) return mostrar('El ID termina en @newsletter');
    const { error } = await createClient()
      .from('stores')
      .update({ canal_whatsapp_id: valor || null })
      .eq('id', storeId);
    mostrar(error ? 'No se guardó' : 'Canal guardado');
  }

  // Agrupados por día (hora de Lima).
  const grupos: { dia: string; posts: PostVista[] }[] = [];
  for (const p of posts) {
    const { dia } = partesLima(p.cuando);
    const g = grupos.at(-1);
    if (g?.dia === dia) g.posts.push(p);
    else grupos.push({ dia, posts: [p] });
  }

  const pendientes = abiertos.filter((p) => estados[p.id] === 'pendiente');

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-label">
        <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-800">{cuenta('pendiente')} por aprobar</span>
        <span className="rounded-full bg-green-100 px-3 py-1 font-semibold text-green-800">{cuenta('aprobado')} aprobados</span>
        <span className="rounded-full bg-zinc-200 px-3 py-1 font-semibold text-zinc-700">{cuenta('pausado')} pausados</span>
        <span className="rounded-full bg-sky-100 px-3 py-1 font-semibold text-sky-800">{publicados} publicados</span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pendientes.length === 0}
          onClick={() => {
            if (confirm(`¿Aprobar los ${pendientes.length} posts pendientes? Saldrán solos a su hora.`))
              void cambiarEstado(pendientes.map((p) => p.id), 'aprobado', `${pendientes.length} posts aprobados`);
          }}
          className="tap rounded-[--radius-control] bg-accent px-4 py-2 text-label font-semibold text-accent-ink disabled:opacity-40"
        >
          ✅ Aprobar todos los pendientes
        </button>
        <button
          type="button"
          onClick={() => setVerConexion((v) => !v)}
          className="tap rounded-[--radius-control] border border-line bg-surface px-4 py-2 text-label"
        >
          {canalIdInicial ? '🟢' : '⚪'} Conexión del canal
        </button>
      </div>

      {!canalIdInicial && !verConexion && (
        <p className="mt-2 text-caption text-muted">
          Aún no está conectado: puedes aprobar desde ya y saldrán cuando conectes el número secundario.
        </p>
      )}

      {verConexion && (
        <div className="mt-3 rounded-[--radius-card] border border-line bg-surface p-4 text-label">
          <p>
            Los mensajes de los clientes llegan al <b>{numero || '—'}</b>. Publica un número secundario que es
            administrador del canal, conectado en Whapi.Cloud.
          </p>
          <label htmlFor="canal-id" className="mt-3 block text-muted">
            ID del canal (termina en @newsletter)
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="canal-id"
              value={canalId}
              onChange={(e) => setCanalId(e.target.value)}
              placeholder="1203…@newsletter"
              className="tap min-w-0 flex-1 rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 outline-none focus:border-accent"
            />
            <button
              type="button"
              onClick={() => void guardarCanal()}
              className="tap rounded-[--radius-control] bg-accent px-3 py-1.5 font-semibold text-accent-ink"
            >
              Guardar
            </button>
          </div>
          <p className="mt-2 text-caption text-muted">
            La clave de Whapi (WHAPI_TOKEN) se guarda aparte, en los secretos de Percha: pídesela a Claude.
          </p>
        </div>
      )}

      {posts.length === 0 && <p className="mt-8 text-center text-muted">Todavía no hay posts programados.</p>}

      {grupos.map((g) => (
        <section key={g.dia} className="mt-6">
          <h2 className="mb-2 text-label font-bold capitalize text-muted">{nombreDia(g.dia)}</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.posts.map((p) => {
              const estado = estados[p.id] ?? p.estado;
              const [colorChip, etiqueta] = chip(p, estado);
              const cerrado = Boolean(p.resultado);
              const { dia, hora } = partesLima(p.cuando);
              return (
                <li
                  key={p.id}
                  className={`flex flex-col rounded-[--radius-card] border-2 bg-surface p-2.5 ${
                    !cerrado && estado === 'aprobado' && p.disponible ? 'border-green-600' : 'border-line'
                  } ${!cerrado && estado === 'pausado' ? 'opacity-60' : ''}`}
                >
                  <div className="mb-2 flex items-center justify-between text-caption text-muted">
                    <span>🕒 {hora}</span>
                    <span className={`rounded-full px-2 py-0.5 font-bold ${colorChip}`}>{etiqueta}</span>
                  </div>
                  {p.foto && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.foto} alt="" loading="lazy" className="aspect-square w-full rounded-lg bg-line/40 object-cover" />
                  )}
                  <div className="flex-1 whitespace-pre-wrap break-words px-0.5 py-2 text-[15px] leading-snug text-ink">
                    {p.tipo === 'encuesta' ? (
                      <>
                        <b>📊 {p.titulo}</b>
                        <ul className="mt-1 list-disc whitespace-normal pl-5">
                          {p.opciones.map((o) => (
                            <li key={o}>{o}</li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <TextoWhatsApp texto={p.final} numero={numero} />
                    )}
                  </div>
                  {p.resultado === 'error' && p.error && <p className="text-caption text-status-sold">{p.error}</p>}

                  {editando === p.id ? (
                    <form
                      className="mt-1 flex flex-col gap-2 text-label"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void guardarEdicion(p, e.currentTarget);
                      }}
                    >
                      <div className="flex gap-2">
                        <label className="flex-1 text-muted">
                          Día
                          <input name="dia" type="date" defaultValue={dia} className="mt-0.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-ink" />
                        </label>
                        <label className="flex-1 text-muted">
                          Hora
                          <input name="hora" type="time" defaultValue={hora} className="mt-0.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-ink" />
                        </label>
                      </div>
                      {p.tipo === 'encuesta' ? (
                        <>
                          <label className="text-muted">
                            Pregunta
                            <input name="titulo" defaultValue={p.titulo ?? ''} className="mt-0.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-ink" />
                          </label>
                          <label className="text-muted">
                            Opciones (una por línea)
                            <textarea name="opciones" rows={5} defaultValue={p.opciones.join('\n')} className="mt-0.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-ink" />
                          </label>
                        </>
                      ) : (
                        <label className="text-muted">
                          Texto
                          <textarea name="texto" rows={8} defaultValue={p.texto ?? ''} className="mt-0.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-ink" />
                          <span className="mt-1 block text-caption">
                            {'{precio}'} = precio de la tienda · {'{link}'} = link a tu WhatsApp · *texto* = negrita
                          </span>
                        </label>
                      )}
                      <div className="flex gap-2">
                        <button type="submit" disabled={ocupado} className="tap flex-1 rounded-[--radius-control] bg-accent py-2 font-semibold text-accent-ink disabled:opacity-50">
                          {ocupado ? 'Guardando…' : 'Guardar'}
                        </button>
                        <button type="button" onClick={() => setEditando(null)} className="tap flex-1 rounded-[--radius-control] border border-line py-2">
                          Cancelar
                        </button>
                      </div>
                    </form>
                  ) : (
                    !cerrado && (
                      <div className="mt-1 flex gap-1.5 text-label font-semibold">
                        {estado === 'aprobado' ? (
                          <button type="button" onClick={() => void cambiarEstado([p.id], 'pendiente', 'Vuelve a pendiente: no saldrá')} className="tap flex-1 rounded-[--radius-control] bg-green-100 py-2 text-green-800">
                            Quitar ✓
                          </button>
                        ) : (
                          <button type="button" disabled={!p.disponible} onClick={() => void cambiarEstado([p.id], 'aprobado', 'Aprobado: saldrá a su hora')} className="tap flex-1 rounded-[--radius-control] bg-green-600 py-2 text-white disabled:opacity-40">
                            ✅ Aprobar
                          </button>
                        )}
                        {estado === 'pausado' ? (
                          <button type="button" onClick={() => void cambiarEstado([p.id], 'pendiente', 'Reanudado: vuelve a pendiente')} className="tap flex-1 rounded-[--radius-control] border border-line py-2">
                            ▶️ Reanudar
                          </button>
                        ) : (
                          <button type="button" onClick={() => void cambiarEstado([p.id], 'pausado', 'Pausado: no saldrá')} className="tap flex-1 rounded-[--radius-control] border border-line py-2">
                            ⏸️ Pausar
                          </button>
                        )}
                        <button type="button" onClick={() => setEditando(p.id)} className="tap flex-1 rounded-[--radius-control] border border-line py-2">
                          ✏️ Editar
                        </button>
                      </div>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
