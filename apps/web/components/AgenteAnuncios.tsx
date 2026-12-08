'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { createClient } from '@/lib/supabase/client';
import { useToast, vibrar } from './Toast';

interface Recomendacion {
  id: string;
  tipo: 'presupuesto' | 'pausar_anuncio' | 'consejo';
  titulo: string;
  explicacion: string | null;
  estado: 'pendiente' | 'aplicada' | 'rechazada' | 'fallo' | 'vencida' | 'nota';
  resultado: string | null;
  created_at: string;
}

interface Campana {
  nombre: string;
  presupuesto_diario_soles: number;
  gasto_7d: number;
  unirme_7d: number;
  costo_por_unirme_7d: number | null;
  compras_meta_7d: number;
  ultimos_14_dias: { fecha: string; gasto: number; unirme: number }[];
}

export interface InformeVista {
  id: string;
  fecha: string;
  titular: string | null;
  resumen: string | null;
  error: string | null;
  created_at: string;
  datos: {
    campanas?: Campana[];
    percha?: { clientes_nuevos_7d: number; prendas_vendidas_7d: number; ventas_7d_soles: number };
  };
  recomendaciones_anuncios: Recomendacion[];
}

const ETIQUETA_ESTADO: Record<Recomendacion['estado'], string> = {
  pendiente: '',
  aplicada: '✅ Aplicado en Meta',
  rechazada: '✋ Rechazado',
  fallo: '⚠️ No se pudo aplicar',
  vencida: '⏳ Venció (ya hay un informe más nuevo)',
  nota: '',
};

const soles = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : `S/${n.toFixed(2).replace('.', ',')}`;

export function AgenteAnuncios({ informes }: { informes: InformeVista[] }) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function llamar(body: Record<string, string>) {
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke('agente-anuncios', { body });
    if (error) return { ok: false, error: 'No se pudo conectar. Intenta de nuevo.' };
    return data as { ok?: boolean; error?: string };
  }

  async function decidir(r: Recomendacion, decision: 'aprobar' | 'rechazar') {
    setOcupado(r.id);
    const res = await llamar({ tipo: 'decidir', id: r.id, decision });
    setOcupado(null);
    if (res.ok) {
      vibrar();
      mostrar(decision === 'aprobar' ? 'Listo, aplicado en Meta' : 'Rechazado');
    } else {
      mostrar(res.error ?? 'No se pudo');
    }
    router.refresh();
  }

  async function revisarAhora() {
    setOcupado('ahora');
    mostrar('Revisando tus anuncios… tarda un minuto');
    const res = await llamar({ tipo: 'ahora' });
    setOcupado(null);
    mostrar(res.ok ? 'Informe nuevo listo' : (res.error ?? 'No se pudo revisar'));
    router.refresh();
  }

  const [hoy, ...anteriores] = informes;

  return (
    <>
      <button
        type="button"
        onClick={() => void revisarAhora()}
        disabled={ocupado !== null}
        className="tap mt-4 w-full rounded-[--radius-control] border border-line bg-surface px-4 py-2.5 text-label font-semibold disabled:opacity-50"
      >
        {ocupado === 'ahora' ? 'Revisando…' : '🔄 Revisar ahora'}
      </button>

      {!hoy && <p className="mt-8 text-center text-muted">Todavía no hay informes. El primero llega mañana a las 8:30.</p>}

      {hoy && <Informe informe={hoy} principal ocupado={ocupado} decidir={decidir} />}

      {anteriores.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">Días anteriores</h2>
          <div className="space-y-3">
            {anteriores.map((i) => (
              <Informe key={i.id} informe={i} ocupado={ocupado} decidir={decidir} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Informe({
  informe: i,
  principal = false,
  ocupado,
  decidir,
}: {
  informe: InformeVista;
  principal?: boolean;
  ocupado: string | null;
  decidir: (r: Recomendacion, d: 'aprobar' | 'rechazar') => void;
}) {
  const fecha = new Date(i.created_at).toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const recs = [...(i.recomendaciones_anuncios ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const acciones = recs.filter((r) => r.tipo !== 'consejo');
  const consejos = recs.filter((r) => r.tipo === 'consejo');

  if (i.error) {
    return (
      <div className="mt-4 rounded-[--radius-card] border border-status-sold/40 bg-status-sold/10 p-4">
        <p className="text-caption text-muted">{fecha}</p>
        <p className="mt-1 font-medium">No pude revisar los anuncios</p>
        <p className="mt-0.5 text-label text-muted">{i.error}</p>
      </div>
    );
  }

  if (!principal) {
    return (
      <details className="rounded-[--radius-card] border border-line bg-surface p-4">
        <summary className="tap cursor-pointer">
          <span className="text-caption text-muted">{fecha}</span>
          <p className="font-medium">{i.titular}</p>
        </summary>
        <p className="mt-2 whitespace-pre-line text-label">{i.resumen}</p>
        {recs.map((r) => (
          <p key={r.id} className="mt-2 text-caption text-muted">
            {r.tipo === 'consejo' ? '💡' : '•'} {r.titulo}
            {ETIQUETA_ESTADO[r.estado] ? ` — ${ETIQUETA_ESTADO[r.estado]}` : ''}
          </p>
        ))}
      </details>
    );
  }

  const c = i.datos.campanas?.[0];
  const p = i.datos.percha;

  return (
    <article className="mt-4">
      <p className="text-caption text-muted">{fecha}</p>
      <h2 className="mt-1 text-[1.15rem] font-semibold leading-snug">{i.titular}</h2>

      {c && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Cifra etiqueta="Gasto 7 días" valor={soles(c.gasto_7d)} />
          <Cifra etiqueta="Se unieron 7 días" valor={String(c.unirme_7d)} />
          <Cifra etiqueta="Costo por persona" valor={soles(c.costo_por_unirme_7d)} />
          <Cifra etiqueta="Clientes nuevos 7 días" valor={p ? String(p.clientes_nuevos_7d) : '—'} />
        </div>
      )}

      <p className="mt-4 whitespace-pre-line rounded-[--radius-card] border border-line bg-surface p-4 text-label">
        {i.resumen}
      </p>

      {acciones.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">Cambios que propone</h3>
          <ul className="space-y-3">
            {acciones.map((r) => (
              <li key={r.id} className="rounded-[--radius-card] border border-accent/40 bg-surface p-4">
                <p className="font-medium">{r.titulo}</p>
                {r.explicacion && <p className="mt-1 text-label text-muted">{r.explicacion}</p>}
                {r.estado === 'pendiente' ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={ocupado !== null}
                      onClick={() => decidir(r, 'aprobar')}
                      className="tap rounded-[--radius-control] bg-ink px-3 py-2 text-label font-semibold text-bg disabled:opacity-50"
                    >
                      {ocupado === r.id ? '…' : '✅ Aprobar'}
                    </button>
                    <button
                      type="button"
                      disabled={ocupado !== null}
                      onClick={() => decidir(r, 'rechazar')}
                      className="tap rounded-[--radius-control] border border-line px-3 py-2 text-label disabled:opacity-50"
                    >
                      ✋ No, gracias
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-label font-semibold">
                    {ETIQUETA_ESTADO[r.estado]}
                    {r.estado === 'fallo' && r.resultado ? `: ${r.resultado}` : ''}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {consejos.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">Para hacer tú</h3>
          <ul className="space-y-2">
            {consejos.map((r) => (
              <li key={r.id} className="rounded-[--radius-card] border border-line bg-surface p-4">
                <p className="font-medium">💡 {r.titulo}</p>
                {r.explicacion && <p className="mt-1 text-label text-muted">{r.explicacion}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {c && c.ultimos_14_dias.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">Día por día ({c.nombre})</h3>
          <div className="overflow-hidden rounded-[--radius-card] border border-line bg-surface">
            <table className="w-full text-label">
              <thead className="text-caption text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Día</th>
                  <th className="px-3 py-2 text-right font-medium">Gasto</th>
                  <th className="px-3 py-2 text-right font-medium">Se unieron</th>
                  <th className="px-3 py-2 text-right font-medium">Costo c/u</th>
                </tr>
              </thead>
              <tbody>
                {[...c.ultimos_14_dias].reverse().slice(0, 7).map((d) => (
                  <tr key={d.fecha} className="border-t border-line">
                    <td className="px-3 py-1.5">{d.fecha.slice(8, 10)}/{d.fecha.slice(5, 7)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{soles(d.gasto)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{d.unirme}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {d.unirme ? soles(d.gasto / d.unirme) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </article>
  );
}

function Cifra({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-[--radius-card] border border-line bg-surface p-3">
      <p className="text-caption text-muted">{etiqueta}</p>
      <p className="mt-0.5 text-[1.1rem] font-semibold tabular-nums">{valor}</p>
    </div>
  );
}
