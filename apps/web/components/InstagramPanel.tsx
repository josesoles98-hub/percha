'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { firmarFotos } from '@/lib/data/inventory';
import { urlMediana } from '@/lib/fotos';
import {
  ESTILOS,
  PIE_POR_DEFECTO,
  POR_MONTON,
  marcaDe,
  puntajePlana,
  textoDePublicacion,
  type Estilo,
} from '@/lib/instagram';
import { createClient } from '@/lib/supabase/client';

import { useToast, vibrar } from './Toast';

/**
 * Instagram (26/12/2026).
 *
 *   · Fotos montón → cada semana, dos fotos con IA (estilo círculo deportivo
 *     y cuadrícula de marcas) con 12 prendas de marca: primero las que
 *     llegaron esa semana y se completa con anteriores (aunque estén
 *     vendidas: lo que importa es que se vea cantidad). Nada sale sin ✅.
 *   · Publicar solo → la fila de prendas disponibles con foto de modelo +
 *     más fotos y de las marcas elegidas. Con el interruptor prendido sale
 *     una por cada hora marcada (Función Edge `instagram-publicar`).
 */

type Pestana = 'montones' | 'solo';
type EstadoMonton = 'en_cola' | 'generando' | 'lista' | 'aprobada' | 'error';

interface Foto {
  id: string;
  position: number;
  thumb: string | null;
}

interface Prenda {
  id: string;
  code: string;
  marca: string;
  estilo: Estilo;
  soloMonton: boolean;
  status: string;
  conModelo: boolean;
  talla: string | null;
  tipo: string | null;
  creada: string;
  fotos: Foto[];
}

interface Elegida {
  prenda: Prenda;
  foto: Foto;
}

interface Armado {
  elegidas: Elegida[];
  resto: Prenda[];
  nuevas: number;
  /** Desde cuándo cuenta «esta semana» (se fija al armar). */
  desde: number;
  cargando: boolean;
}

interface Monton {
  id: string;
  estilo: Estilo;
  estado: EstadoMonton;
  resultado_path: string | null;
  error: string | null;
  item_ids: string[];
  foto_ids: string[];
  created_at: string;
  updated_at: string;
}

interface Ajustes {
  activo: boolean;
  horas: number[];
  pie: string;
  hl_account_id: string | null;
}

interface Publicacion {
  id: string;
  item_id: string | null;
  monton_id: string | null;
  estado: 'publicando' | 'publicada' | 'error';
  texto: string | null;
  error: string | null;
  origen: 'auto' | 'a_mano';
  created_at: string;
  code: string | null;
}

const SEMANA_MS = 7 * 24 * 3600 * 1000;
const HORAS = Array.from({ length: 16 }, (_, i) => i + 8); // 8 a 23 h

function corto(code: string): string {
  const n = code.match(/(\d+)$/)?.[1];
  return n ? `#${Number(n)}` : code;
}

function mezclar<T>(lista: T[]): T[] {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i] as T;
    a[i] = a[j] as T;
    a[j] = t;
  }
  return a;
}

function fecha(iso: string): string {
  return new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// La foto plana de cada prenda se calcula una sola vez por visita.
const plana = new Map<string, Promise<Foto | null>>();
function fotoPlana(p: Prenda): Promise<Foto | null> {
  let promesa = plana.get(p.id);
  if (!promesa) {
    promesa = (async () => {
      let mejor: { foto: Foto; puntaje: number } | null = null;
      for (const f of p.fotos) {
        const url = urlMediana(f.thumb);
        if (!url) continue;
        const puntaje = await puntajePlana(url);
        if (puntaje !== null && (!mejor || puntaje < mejor.puntaje)) mejor = { foto: f, puntaje };
      }
      return mejor?.foto ?? null;
    })();
    plana.set(p.id, promesa);
  }
  return promesa;
}

/** Como mucho por foto: que se vea variado (no 7 shorts negros seguidos). */
const TOPE_POR_TIPO: Record<string, number> = { casaca: 5, polera: 5, polo: 4, camisa: 3, short: 2, pantalon: 3, jean: 2, accesorio: 1 };

/** Primero lo que más luce en la foto: casacas, poleras, polos, camisas. */
const ORDEN_TIPO: Record<string, number> = { casaca: 0, polera: 1, camisa: 2, polo: 3, otro: 4, pantalon: 5, jean: 5, short: 6, accesorio: 7 };

/** Intercala los tipos (casaca, polera, polo, jean…) para que la foto sea variada. */
function variado(lista: Prenda[]): Prenda[] {
  const grupos = new Map<string, Prenda[]>();
  for (const p of lista) {
    const tipo = p.tipo ?? 'otro';
    grupos.set(tipo, [...(grupos.get(tipo) ?? []), p]);
  }
  const orden = [...grupos.keys()].sort((a, b) => (ORDEN_TIPO[a] ?? 4) - (ORDEN_TIPO[b] ?? 4));
  const salida: Prenda[] = [];
  while (salida.length < lista.length) {
    for (const tipo of orden) {
      const p = grupos.get(tipo)?.shift();
      if (p) salida.push(p);
    }
  }
  return salida;
}

/**
 * Saca de la fila las siguientes que tengan foto plana, hasta completar
 * `cuantas`, sin pasarse del tope de cada tipo contando las que ya están.
 */
async function tomarConFoto(fila: Prenda[], cuantas: number, yaEstan: Elegida[]) {
  const tomadas: Elegida[] = [];
  const cuenta = new Map<string, number>();
  for (const e of yaEstan) cuenta.set(e.prenda.tipo ?? 'otro', (cuenta.get(e.prenda.tipo ?? 'otro') ?? 0) + 1);
  const cabe = (p: Prenda) => {
    const tipo = p.tipo ?? 'otro';
    const tope = TOPE_POR_TIPO[tipo];
    return tope === undefined || (cuenta.get(tipo) ?? 0) < tope;
  };
  const saltadas: Prenda[] = [];
  let i = 0;
  while (tomadas.length < cuantas && i < fila.length) {
    const tanda = fila.slice(i, i + 6);
    i += tanda.length;
    const fotos = await Promise.all(tanda.map((p) => (cabe(p) ? fotoPlana(p) : Promise.resolve(null))));
    tanda.forEach((p, k) => {
      const foto = fotos[k];
      if (tomadas.length >= cuantas || !cabe(p)) {
        saltadas.push(p);
        return;
      }
      if (!foto) return;
      const tipo = p.tipo ?? 'otro';
      cuenta.set(tipo, (cuenta.get(tipo) ?? 0) + 1);
      tomadas.push({ prenda: p, foto });
    });
  }
  // Las que no cupieron por el tope siguen disponibles para «cambiar».
  return { tomadas, resto: [...fila.slice(i), ...saltadas] };
}

export function InstagramPanel({ storeId }: { storeId: string }) {
  const { mostrar } = useToast();
  const [pestana, setPestana] = useState<Pestana>('montones');
  const [prendas, setPrendas] = useState<Prenda[] | null>(null);
  const [montones, setMontones] = useState<Monton[]>([]);
  const [publicaciones, setPublicaciones] = useState<Publicacion[]>([]);

  const leerPrendas = useCallback(async () => {
    const { data, error } = await createClient()
      .from('items')
      .select('id, code, status, con_modelo, ai_tipo, created_at, brands(name), sizes(label), item_photos(id, position, thumb_path, status)')
      .eq('store_id', storeId)
      .is('deleted_at', null)
      .not('brand_id', 'is', null)
      .order('created_at', { ascending: false })
      .order('code', { ascending: false })
      .limit(2000);
    if (error) throw new Error(error.message);
    const lista: Prenda[] = [];
    for (const it of data ?? []) {
      const marca = marcaDe((it.brands as unknown as { name: string } | null)?.name);
      if (!marca || it.ai_tipo === 'zapatilla') continue;
      lista.push({
        id: it.id as string,
        code: it.code as string,
        marca: marca.nombre,
        estilo: marca.estilo,
        soloMonton: Boolean(marca.soloMonton),
        status: it.status as string,
        conModelo: Boolean(it.con_modelo),
        talla: (it.sizes as unknown as { label: string } | null)?.label ?? null,
        tipo: (it.ai_tipo as string | null) ?? null,
        creada: it.created_at as string,
        fotos: ((it.item_photos ?? []) as Array<{ id: string; position: number; thumb_path: string | null; status: string }>)
          .filter((f) => f.status !== 'failed')
          .sort((a, b) => a.position - b.position)
          .map((f) => ({ id: f.id, position: f.position, thumb: f.thumb_path && f.thumb_path !== 'x' ? f.thumb_path : null })),
      });
    }
    return lista;
  }, [storeId]);

  const leerMontones = useCallback(async () => {
    const { data, error } = await createClient()
      .from('montones')
      .select('id, estilo, estado, resultado_path, error, item_ids, foto_ids, created_at, updated_at')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    return (data ?? []) as Monton[];
  }, [storeId]);

  const leerPublicaciones = useCallback(async () => {
    const { data, error } = await createClient()
      .from('ig_publicaciones')
      .select('id, item_id, monton_id, estado, texto, error, origen, created_at, items(code)')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map(
      (r): Publicacion => ({
        id: r.id as string,
        item_id: (r.item_id as string | null) ?? null,
        monton_id: (r.monton_id as string | null) ?? null,
        estado: r.estado as Publicacion['estado'],
        texto: (r.texto as string | null) ?? null,
        error: (r.error as string | null) ?? null,
        origen: r.origen as Publicacion['origen'],
        created_at: r.created_at as string,
        code: (r.items as unknown as { code: string } | null)?.code ?? null,
      }),
    );
  }, [storeId]);

  const refrescar = useCallback(async () => {
    try {
      const [p, m, pub] = await Promise.all([leerPrendas(), leerMontones(), leerPublicaciones()]);
      setPrendas(p);
      setMontones(m);
      setPublicaciones(pub);
    } catch (e) {
      mostrar(e instanceof Error ? e.message : 'No se pudo cargar');
    }
  }, [leerPrendas, leerMontones, leerPublicaciones, mostrar]);

  useEffect(() => {
    const t = setTimeout(() => void refrescar(), 0);
    return () => clearTimeout(t);
  }, [refrescar]);

  const trabajando = montones.filter((m) => m.estado === 'en_cola' || m.estado === 'generando').length;

  // Mientras la IA trabaja, el avance se actualiza solo.
  useEffect(() => {
    if (trabajando === 0) return;
    const t = setInterval(() => {
      void leerMontones()
        .then(setMontones)
        .catch(() => undefined);
    }, 6000);
    return () => clearInterval(t);
  }, [trabajando, leerMontones]);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-40 pt-safe">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-bg/95 py-3 backdrop-blur">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Salir
        </Link>
        <p className="text-label font-semibold" role="status">
          {prendas === null ? 'Cargando…' : trabajando > 0 ? `✨ La IA está haciendo ${trabajando}` : '📸 Instagram'}
        </p>
        <span className="w-12" />
      </header>

      <nav className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Instagram">
        {(
          [
            ['montones', '🧺 Fotos montón'],
            ['solo', '📤 Publicar solo'],
          ] as Array<[Pestana, string]>
        ).map(([id, texto]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPestana(id)}
            aria-current={pestana === id ? 'page' : undefined}
            className={`tap shrink-0 rounded-full border px-3.5 py-2 text-label ${
              pestana === id ? 'border-accent bg-accent font-medium text-accent-ink' : 'border-line bg-surface'
            }`}
          >
            {texto}
          </button>
        ))}
      </nav>

      {prendas === null ? (
        <p className="py-16 text-center text-label text-muted">Cargando prendas…</p>
      ) : pestana === 'montones' ? (
        <Montones
          storeId={storeId}
          prendas={prendas}
          montones={montones}
          refrescarMontones={async () => setMontones(await leerMontones())}
        />
      ) : (
        <PublicarSolo
          storeId={storeId}
          prendas={prendas}
          publicaciones={publicaciones}
          refrescar={async () => setPublicaciones(await leerPublicaciones())}
        />
      )}
    </div>
  );
}

// ── Fotos montón ─────────────────────────────────────────────────────────

function Montones({
  storeId,
  prendas,
  montones,
  refrescarMontones,
}: {
  storeId: string;
  prendas: Prenda[];
  montones: Monton[];
  refrescarMontones: () => Promise<void>;
}) {
  const { mostrar } = useToast();
  const vacio: Armado = { elegidas: [], resto: [], nuevas: 0, desde: 0, cargando: true };
  const [armados, setArmados] = useState<Record<Estilo, Armado>>({ circulo: vacio, cuadricula: vacio });
  const [enviando, setEnviando] = useState<Estilo | null>(null);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());

  const armar = useCallback(
    async (estilo: Estilo) => {
      setArmados((a) => ({ ...a, [estilo]: { ...a[estilo], cargando: true } }));
      const desde = Date.now() - SEMANA_MS;
      const usadas = new Set(montones.flatMap((m) => m.item_ids));
      const delEstilo = prendas.filter((p) => p.estilo === estilo);
      const nuevas = delEstilo.filter((p) => new Date(p.creada).getTime() >= desde);
      const viejas = delEstilo.filter((p) => new Date(p.creada).getTime() < desde);
      // Primero lo que llegó esta semana; se completa con anteriores que
      // todavía no salieron en otra foto, y recién después con las repetidas.
      const fila = [
        ...variado(mezclar(nuevas)),
        ...variado(mezclar(viejas.filter((p) => !usadas.has(p.id)))),
        ...mezclar(viejas.filter((p) => usadas.has(p.id))),
      ];
      const { tomadas, resto } = await tomarConFoto(fila, POR_MONTON, []);
      setArmados((a) => ({ ...a, [estilo]: { elegidas: tomadas, resto, nuevas: nuevas.length, desde, cargando: false } }));
    },
    [prendas, montones],
  );

  // Se arma una vez al entrar (no cada vez que cambia la lista de fotos).
  const [armadoInicial, setArmadoInicial] = useState(false);
  useEffect(() => {
    if (armadoInicial) return;
    const t = setTimeout(() => {
      setArmadoInicial(true);
      void armar('circulo');
      void armar('cuadricula');
    }, 0);
    return () => clearTimeout(t);
  }, [armadoInicial, armar]);

  const cambiarUna = async (estilo: Estilo, indice: number) => {
    const actual = armados[estilo];
    const quedan = actual.elegidas.filter((_, i) => i !== indice);
    const { tomadas, resto } = await tomarConFoto(actual.resto, 1, quedan);
    if (tomadas.length === 0) {
      mostrar('No quedan más prendas de este estilo');
      return;
    }
    vibrar();
    const entra = tomadas[0] as Elegida;
    setArmados((a) => {
      const elegidas = a[estilo].elegidas.slice();
      const sale = elegidas[indice];
      elegidas[indice] = entra;
      // La que sale vuelve al final de la fila, por si se arrepiente.
      return { ...a, [estilo]: { ...a[estilo], elegidas, resto: sale ? [...resto, sale.prenda] : resto } };
    });
  };

  const generar = async (estilo: Estilo) => {
    const elegidas = armados[estilo].elegidas;
    if (elegidas.length < 6) {
      mostrar('Hacen falta al menos 6 prendas con foto plana');
      return;
    }
    setEnviando(estilo);
    const supabase = createClient();
    const { error } = await supabase.from('montones').insert({
      store_id: storeId,
      estilo,
      item_ids: elegidas.map((e) => e.prenda.id),
      foto_ids: elegidas.map((e) => e.foto.id),
    });
    setEnviando(null);
    if (error) {
      mostrar(error.message);
      return;
    }
    vibrar();
    mostrar('✨ La IA está armando la foto (≈1 minuto)');
    // No se espera: la foto aparece sola abajo cuando esté.
    void supabase.functions.invoke('montones', { body: {} }).then(() => void refrescarMontones());
    await refrescarMontones();
  };

  // Firma las fotos generadas que todavía no tienen URL.
  const rutas = useMemo(
    () => montones.map((m) => m.resultado_path).filter((r): r is string => Boolean(r)),
    [montones],
  );
  useEffect(() => {
    const faltan = rutas.filter((r) => !urls.has(r));
    if (faltan.length === 0) return;
    let vivo = true;
    void firmarFotos(createClient(), faltan, 6 * 3600).then((nuevas) => {
      if (vivo) setUrls((u) => new Map([...u, ...nuevas]));
    });
    return () => {
      vivo = false;
    };
  }, [rutas, urls]);


  return (
    <>
      <p className="mt-3 text-label">
        Cada semana, dos fotos con 12 prendas de marca.{' '}
        <span className="text-muted">Primero las que llegaron estos 7 días; se completa con anteriores. Toca una prenda para cambiarla.</span>
      </p>

      {(['circulo', 'cuadricula'] as Estilo[]).map((estilo) => {
        const a = armados[estilo];
        const nuevasElegidas = a.elegidas.filter((e) => new Date(e.prenda.creada).getTime() >= a.desde).length;
        return (
          <section key={estilo} className="mt-5 rounded-[--radius-card] border border-line bg-surface p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-title leading-tight">
                  {ESTILOS[estilo].emoji} {ESTILOS[estilo].titulo}
                </h2>
                <p className="text-caption text-muted">{ESTILOS[estilo].detalle}</p>
              </div>
              <button
                type="button"
                onClick={() => void armar(estilo)}
                disabled={a.cargando}
                className="tap shrink-0 rounded-full border border-line bg-bg px-3 py-1.5 text-caption disabled:opacity-50"
              >
                🔀 Otras
              </button>
            </div>
            <p className="mt-1 text-caption">
              {a.cargando
                ? 'Buscando la foto plana de cada prenda…'
                : `${a.elegidas.length} prendas · ${nuevasElegidas} de esta semana (llegaron ${a.nuevas})`}
            </p>
            <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              {a.elegidas.map((e, i) => (
                <button
                  key={e.prenda.id}
                  type="button"
                  onClick={() => void cambiarUna(estilo, i)}
                  className="tap text-left"
                  aria-label={`Cambiar ${corto(e.prenda.code)} ${e.prenda.marca}`}
                >
                  <div className="relative aspect-[3/4] overflow-hidden rounded-[--radius-control] bg-bg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={urlMediana(e.foto.thumb) ?? ''} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {e.prenda.status !== 'available' && (
                      <span className="absolute left-1 top-1 rounded bg-bg/90 px-1 text-[11px]">vendida</span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] leading-tight">
                    {corto(e.prenda.code)} {e.prenda.marca}
                  </p>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void generar(estilo)}
              disabled={a.cargando || enviando !== null}
              className="tap mt-3 w-full rounded-[--radius-control] bg-accent py-3 text-label font-semibold text-accent-ink disabled:opacity-50"
            >
              {enviando === estilo ? 'Enviando…' : `✨ Generar foto (${a.elegidas.length} prendas)`}
            </button>
          </section>
        );
      })}

      <h2 className="mt-8 text-title">Fotos generadas</h2>
      {montones.length === 0 && <p className="py-6 text-label text-muted">Todavía no hay ninguna.</p>}
      <div className="mt-2 grid gap-4 sm:grid-cols-2">
        {montones.map((m) => (
          <TarjetaMonton
            key={m.id}
            storeId={storeId}
            monton={m}
            url={m.resultado_path ? (urls.get(m.resultado_path) ?? null) : null}
            refrescar={refrescarMontones}
          />
        ))}
      </div>
    </>
  );
}

function TarjetaMonton({
  storeId,
  monton: m,
  url,
  refrescar,
}: {
  storeId: string;
  monton: Monton;
  url: string | null;
  refrescar: () => Promise<void>;
}) {
  const { mostrar } = useToast();
  const [ocupado, setOcupado] = useState(false);

  const cambiar = async (cambios: Record<string, unknown>) => {
    setOcupado(true);
    const { error } = await createClient().from('montones').update(cambios).eq('id', m.id);
    setOcupado(false);
    if (error) mostrar(error.message);
    else vibrar();
    await refrescar();
  };

  const otraVez = async () => {
    setOcupado(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('montones')
      .insert({ store_id: storeId, estilo: m.estilo, item_ids: m.item_ids, foto_ids: m.foto_ids });
    setOcupado(false);
    if (error) {
      mostrar(error.message);
      return;
    }
    mostrar('✨ Haciendo otra versión con las mismas prendas');
    void supabase.functions.invoke('montones', { body: {} }).then(() => void refrescar());
    await refrescar();
  };

  const borrar = async () => {
    setOcupado(true);
    const supabase = createClient();
    if (m.resultado_path) await supabase.storage.from('item-photos').remove([m.resultado_path]);
    const { error } = await supabase.from('montones').delete().eq('id', m.id);
    setOcupado(false);
    if (error) mostrar(error.message);
    await refrescar();
  };

  const haciendo = m.estado === 'en_cola' || m.estado === 'generando';
  return (
    <article className="overflow-hidden rounded-[--radius-card] border border-line bg-surface">
      <div className="relative aspect-[3/4] bg-bg">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={`Foto montón ${ESTILOS[m.estilo].titulo}`} className="h-full w-full object-contain" />
        ) : (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-label text-muted">
            {haciendo ? '✨ La IA está acomodando las prendas…' : m.estado === 'error' ? `⚠️ ${m.error ?? 'Falló'}` : 'Cargando…'}
          </p>
        )}
      </div>
      <div className="p-3">
        <p className="text-caption text-muted">
          {ESTILOS[m.estilo].emoji} {ESTILOS[m.estilo].titulo} · {m.item_ids.length} prendas · {fecha(m.created_at)}
        </p>
        {m.estado === 'lista' && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button type="button" disabled={ocupado} onClick={() => void cambiar({ estado: 'aprobada', aprobada_at: new Date().toISOString() })} className="tap rounded-[--radius-control] bg-accent py-2 text-caption font-semibold text-accent-ink disabled:opacity-50">
              ✅ Aprobar
            </button>
            <button type="button" disabled={ocupado} onClick={() => void otraVez()} className="tap rounded-[--radius-control] border border-line bg-bg py-2 text-caption disabled:opacity-50">
              🔁 Otra vez
            </button>
            <button type="button" disabled={ocupado} onClick={() => void borrar()} className="tap rounded-[--radius-control] border border-line bg-bg py-2 text-caption disabled:opacity-50">
              🗑️ Borrar
            </button>
          </div>
        )}
        {m.estado === 'error' && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button type="button" disabled={ocupado} onClick={() => void otraVez()} className="tap rounded-[--radius-control] border border-line bg-bg py-2 text-caption disabled:opacity-50">
              🔁 Reintentar
            </button>
            <button type="button" disabled={ocupado} onClick={() => void borrar()} className="tap rounded-[--radius-control] border border-line bg-bg py-2 text-caption disabled:opacity-50">
              🗑️ Borrar
            </button>
          </div>
        )}
        {m.estado === 'aprobada' && (
          <>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-caption font-medium">✅ Aprobada</p>
              <button type="button" disabled={ocupado} onClick={() => void otraVez()} className="tap rounded-full border border-line bg-bg px-3 py-1 text-caption disabled:opacity-50">
                🔁 Otra versión
              </button>
            </div>
            <CarruselMonton monton={m} url={url} />
          </>
        )}
      </div>
    </article>
  );
}

// ── Carrusel con música ──────────────────────────────────────────────────

/** Instagram acepta hasta 20 fotos: 1 montón + 4 prendas × 4 fotos = 17. */
const PRENDAS_CARRUSEL = 4;
const FOTOS_POR_PRENDA = 4;

interface PrendaCarrusel {
  id: string;
  code: string;
  marca: string;
  disponible: boolean;
  /** En orden: la de modelo primero y luego las generales. */
  fotos: Array<{ ruta: string; thumb: string | null }>;
}

/**
 * Instagram corta todas las fotos de un carrusel al formato de la primera.
 * Por eso todas salen en 3:4 a 1080×1440 (el tamaño exacto que publica): las
 * fotos de las prendas ya son 3:4 y entran enteras; si alguna tiene otro
 * formato (fotos planas cuadradas, montones viejos en 4:5) se encaja completa
 * y el espacio que sobra se rellena con su propio piso reflejado, para que
 * parezca que el piso sigue. Las fotos de detalle (la prenda llega al borde)
 * se recortan un poco de los costados en vez de rellenarse.
 */
const ANCHO_IG = 1080;
const ALTO_IG = 1440;
type Lado = 'arriba' | 'abajo' | 'izq' | 'der';

function nuevoCanvas(ancho: number, alto: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(ancho));
  c.height = Math.max(1, Math.round(alto));
  return c;
}

/** Desenfoque suave: achicar en dos pasos y volver a agrandar (sirve en todos los celulares). */
function desenfocar(src: HTMLCanvasElement): HTMLCanvasElement {
  let actual = src;
  for (const f of [3, 16, 3, 1]) {
    const c = nuevoCanvas(src.width / f, src.height / f);
    const x = c.getContext('2d');
    if (!x) return src;
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(actual, 0, 0, c.width, c.height);
    actual = c;
  }
  return actual;
}

/** El borde de la foto en espejo, del grueso pedido (pegado a la foto queda la orilla). */
function espejo(img: ImageBitmap, lado: Lado, ancho: number, alto: number, escala: number): HTMLCanvasElement {
  const t = nuevoCanvas(ancho, alto);
  const c = t.getContext('2d');
  if (!c) return t;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  const vertical = lado === 'arriba' || lado === 'abajo';
  // Cuántos px de la foto original entran en ese grueso.
  const fuente = Math.min(vertical ? img.height : img.width, (vertical ? t.height : t.width) / escala);
  if (vertical) {
    c.translate(0, t.height);
    c.scale(1, -1);
    c.drawImage(img, 0, lado === 'arriba' ? 0 : img.height - fuente, img.width, fuente, 0, 0, t.width, t.height);
  } else {
    c.translate(t.width, 0);
    c.scale(-1, 1);
    c.drawImage(img, lado === 'izq' ? 0 : img.width - fuente, 0, fuente, img.height, 0, 0, t.width, t.height);
  }
  return t;
}

/**
 * Cuántos px (de la foto original) hay desde el borde hasta donde empieza la
 * prenda: se mira la foto en chiquito y, fila por fila hacia adentro, cuántos
 * puntos cambian mucho respecto del borde (el piso cambia poco; una prenda,
 * mucho).
 */
function pisoLibre(img: ImageBitmap, lado: Lado, maximo: number): number {
  const esc = 64 / Math.max(img.width, img.height);
  const aw = Math.max(1, Math.round(img.width * esc));
  const ah = Math.max(1, Math.round(img.height * esc));
  const c = nuevoCanvas(aw, ah);
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return maximo;
  x.drawImage(img, 0, 0, aw, ah);
  const d = x.getImageData(0, 0, aw, ah).data;
  const v = (k: number) => d[k] ?? 0;
  const vertical = lado === 'arriba' || lado === 'abajo';
  const hondo = vertical ? ah : aw;
  const largo = vertical ? aw : ah;
  // i = distancia al borde (hacia adentro), j = posición a lo largo del borde.
  const punto = (i: number, j: number) => {
    const [col, fila] = lado === 'arriba' ? [j, i] : lado === 'abajo' ? [j, ah - 1 - i] : lado === 'izq' ? [i, j] : [aw - 1 - i, j];
    return (fila * aw + col) * 4;
  };
  const tope = Math.min(hondo - 1, Math.ceil(maximo * esc));
  for (let i = 2; i <= tope; i++) {
    let distintos = 0;
    for (let j = 0; j < largo; j++) {
      const a = punto(1, j);
      const b = punto(i, j);
      if (Math.abs(v(a) - v(b)) + Math.abs(v(a + 1) - v(b + 1)) + Math.abs(v(a + 2) - v(b + 2)) > 140) distintos++;
    }
    if (distintos > largo * 0.06) return (i - 1) / esc;
  }
  return maximo;
}

/**
 * La franja que sobra, hecha con el piso de la misma foto en espejo (la
 * textura sigue sin costura). Si la prenda está cerca del borde, se refleja
 * solo la tira de piso libre y se repite, para que no salga la prenda al
 * revés. Hacia afuera se va desenfocando, para que no se note el truco.
 */
function franjaEnEspejo(
  img: ImageBitmap,
  lado: Lado,
  ancho: number,
  alto: number,
  escala: number,
  libre: number,
): HTMLCanvasElement {
  const t = nuevoCanvas(ancho, alto);
  const c = t.getContext('2d');
  if (!c) return t;
  const vertical = lado === 'arriba' || lado === 'abajo';
  const largo = vertical ? t.height : t.width;
  const s = Math.max(1, Math.min(largo, Math.round(libre * 0.9)));
  const m = espejo(img, lado, vertical ? t.width : s, vertical ? s : t.height, escala);
  // Tiras desde la foto hacia afuera, una derecha y otra volteada.
  for (let k = 0, hecho = 0; hecho < largo; k++, hecho += s) {
    const volteada = k % 2 === 1;
    c.save();
    if (lado === 'abajo') c.translate(0, hecho);
    if (lado === 'arriba') c.translate(0, largo - hecho - s);
    if (lado === 'der') c.translate(hecho, 0);
    if (lado === 'izq') c.translate(largo - hecho - s, 0);
    if (volteada && vertical) {
      c.translate(0, s);
      c.scale(1, -1);
    } else if (volteada) {
      c.translate(s, 0);
      c.scale(-1, 1);
    }
    c.drawImage(m, 0, 0);
    c.restore();
  }

  const borroso = desenfocar(t);
  const b = borroso.getContext('2d');
  if (!b) return t;
  // Opaco en el borde de afuera, transparente pegado a la foto.
  const [x1, y1, x2, y2] =
    lado === 'arriba' ? [0, 0, 0, largo] : lado === 'abajo' ? [0, largo, 0, 0] : lado === 'izq' ? [0, 0, largo, 0] : [largo, 0, 0, 0];
  const grad = b.createLinearGradient(x1, y1, x2, y2);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.85)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  b.globalCompositeOperation = 'destination-in';
  b.fillStyle = grad;
  b.fillRect(0, 0, t.width, t.height);
  c.drawImage(borroso, 0, 0);
  return t;
}

async function aFormatoInstagram(blob: Blob): Promise<Blob> {
  const img = await createImageBitmap(blob);
  const lienzo = document.createElement('canvas');
  lienzo.width = ANCHO_IG;
  lienzo.height = ALTO_IG;
  const ctx = lienzo.getContext('2d');
  if (!ctx) return blob;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  let escala = Math.min(ANCHO_IG / img.width, ALTO_IG / img.height);
  const sobraAlto = ALTO_IG - img.height * escala > 2;
  const sobraAncho = ANCHO_IG - img.width * escala > 2;
  // Si la foto no es 3:4 sobran dos franjas. Se ve cuánto piso libre hay en
  // cada borde antes de la prenda (en px del resultado).
  const lados: [Lado, Lado] = sobraAlto ? ['arriba', 'abajo'] : ['izq', 'der'];
  const franja = sobraAlto ? (ALTO_IG - img.height * escala) / 2 : (ANCHO_IG - img.width * escala) / 2;
  const libres = sobraAlto || sobraAncho ? lados.map((l) => pisoLibre(img, l, franja / escala) * escala) : [];
  // Foto de detalle (la prenda llega al borde): rellenar haría ver la prenda
  // reflejada, así que se recorta un poco de los costados. Las fotos de la
  // prenda entera tienen piso alrededor y salen completas.
  const detalle = libres.some((l) => l < 48);
  if (detalle) escala = Math.max(ANCHO_IG / img.width, ALTO_IG / img.height);
  const w = Math.round(img.width * escala);
  const h = Math.round(img.height * escala);
  const x0 = Math.round((ANCHO_IG - w) / 2);
  const y0 = Math.round((ALTO_IG - h) / 2);
  ctx.drawImage(img, x0, y0, w, h);
  if (!detalle && libres.length === 2) {
    const [libre1 = 0, libre2 = 0] = libres;
    if (sobraAlto) {
      if (y0 > 0) ctx.drawImage(franjaEnEspejo(img, 'arriba', ANCHO_IG, y0, escala, libre1), 0, 0);
      const abajo = ALTO_IG - y0 - h;
      if (abajo > 0) ctx.drawImage(franjaEnEspejo(img, 'abajo', ANCHO_IG, abajo, escala, libre2), 0, y0 + h);
    } else {
      if (x0 > 0) ctx.drawImage(franjaEnEspejo(img, 'izq', x0, ALTO_IG, escala, libre1), 0, 0);
      const der = ANCHO_IG - x0 - w;
      if (der > 0) ctx.drawImage(franjaEnEspejo(img, 'der', der, ALTO_IG, escala, libre2), x0 + w, 0);
    }
  }
  img.close();
  return new Promise((listo) => lienzo.toBlob((b) => listo(b ?? blob), 'image/jpeg', 0.93));
}

/**
 * Tras la foto montón van 3–4 prendas de esa misma foto (las que tienen foto
 * de modelo): modelo + fotos generales de cada una. Se guardan en el celular
 * en orden y él las sube desde Instagram para ponerles música (por la API no
 * se puede agregar música).
 */
function CarruselMonton({ monton: m, url }: { monton: Monton; url: string | null }) {
  const { mostrar } = useToast();
  const [prendas, setPrendas] = useState<PrendaCarrusel[] | null>(null);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [archivos, setArchivos] = useState<File[] | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [avance, setAvance] = useState<{ hechas: number; total: number } | null>(null);
  const [guardadas, setGuardadas] = useState(false);
  const ids = m.item_ids.join(',');

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const orden = ids.split(',');
      const { data, error } = await createClient()
        .from('items')
        .select('id, code, status, brands(name), item_photos(position, storage_path, hd_path, thumb_path, status)')
        .in('id', orden)
        .eq('con_modelo', true)
        .is('deleted_at', null);
      if (!vivo) return;
      if (error) {
        mostrar(error.message);
        setPrendas([]);
        return;
      }
      const lista: PrendaCarrusel[] = (data ?? [])
        .map((it) => ({
          id: it.id as string,
          code: it.code as string,
          marca: marcaDe((it.brands as unknown as { name: string } | null)?.name)?.nombre ?? '',
          disponible: it.status === 'available',
          fotos: ((it.item_photos ?? []) as Array<{ position: number; storage_path: string | null; hd_path: string | null; thumb_path: string | null; status: string }>)
            .filter((f) => f.status !== 'failed' && (f.hd_path || f.storage_path))
            .sort((a, b) => a.position - b.position)
            // La HD (2048 px): la de 1280 mide 960 de ancho y en Instagram (1080) se veía borrosa.
            .map((f) => ({ ruta: (f.hd_path ?? f.storage_path) as string, thumb: f.thumb_path && f.thumb_path !== 'x' ? f.thumb_path : null })),
        }))
        .filter((p) => p.fotos.length >= 2)
        // Primero las que todavía se pueden vender; luego en el orden del montón.
        .sort((a, b) => Number(b.disponible) - Number(a.disponible) || orden.indexOf(a.id) - orden.indexOf(b.id));
      setPrendas(lista);
      setElegidas(lista.slice(0, PRENDAS_CARRUSEL).map((p) => p.id));
    })();
    return () => {
      vivo = false;
    };
  }, [ids, mostrar]);

  const alternar = (id: string) => {
    setArchivos(null);
    setGuardadas(false);
    setElegidas((e) => {
      if (e.includes(id)) return e.filter((x) => x !== id);
      if (e.length >= PRENDAS_CARRUSEL) {
        mostrar(`Máximo ${PRENDAS_CARRUSEL} prendas`);
        return e;
      }
      return [...e, id];
    });
  };

  const elegidasEnOrden = (prendas ?? []).filter((p) => elegidas.includes(p.id));
  const total = 1 + elegidasEnOrden.reduce((n, p) => n + Math.min(p.fotos.length, FOTOS_POR_PRENDA), 0);

  // Se bajan antes, en un toque aparte: el iPhone solo deja guardar si el
  // botón de compartir se toca justo antes (sin esperas de por medio).
  const preparar = async () => {
    if (!url) return;
    setPreparando(true);
    try {
      const rutas = elegidasEnOrden.flatMap((p) => p.fotos.slice(0, FOTOS_POR_PRENDA).map((f) => f.ruta));
      const firmadas = await firmarFotos(createClient(), rutas, 900);
      const urls = [url, ...rutas.map((r) => firmadas.get(r)).filter((u): u is string => Boolean(u))];
      setAvance({ hechas: 0, total: urls.length });
      let hechas = 0;
      const blobs = await Promise.all(
        urls.map(async (u) => {
          const r = await fetch(u);
          if (!r.ok) throw new Error(String(r.status));
          const lista = await aFormatoInstagram(await r.blob());
          hechas++;
          setAvance({ hechas, total: urls.length });
          return lista;
        }),
      );
      const dia = m.created_at.slice(0, 10);
      setArchivos(blobs.map((b, i) => new File([b], `carrusel-${dia}-${String(i + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' })));
    } catch {
      mostrar('No se pudieron bajar las fotos');
    } finally {
      setPreparando(false);
    }
  };

  const guardar = async () => {
    if (!archivos) return;
    try {
      if (navigator.canShare?.({ files: archivos })) {
        await navigator.share({ files: archivos });
      } else {
        for (const archivo of archivos) {
          const enlace = document.createElement('a');
          enlace.href = URL.createObjectURL(archivo);
          enlace.download = archivo.name;
          enlace.click();
          setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      vibrar();
      setGuardadas(true);
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      mostrar('No se pudieron guardar las fotos');
    }
  };

  return (
    <div className="mt-3 rounded-[--radius-control] border border-line bg-bg p-2.5">
      <p className="text-label font-semibold">🎵 Carrusel para subir con música</p>
      <p className="text-caption text-muted">
        Foto montón y luego {PRENDAS_CARRUSEL} prendas de la foto: modelo + fotos generales de cada una. Toca para quitar o poner.
      </p>
      {prendas === null ? (
        <p className="py-3 text-caption text-muted">Buscando prendas con foto de modelo…</p>
      ) : prendas.length === 0 ? (
        <p className="py-3 text-caption text-muted">Ninguna prenda de esta foto tiene foto de modelo: se guarda solo la foto montón.</p>
      ) : (
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {prendas.map((p) => {
            const n = elegidas.indexOf(p.id);
            return (
              <button key={p.id} type="button" onClick={() => alternar(p.id)} aria-pressed={n >= 0} className="tap text-left">
                <div className={`relative aspect-[3/4] overflow-hidden rounded-[--radius-control] border-2 ${n >= 0 ? 'border-accent' : 'border-transparent opacity-50'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urlMediana(p.fotos[0]?.thumb) ?? ''} alt="" loading="lazy" className="h-full w-full object-cover" />
                  {n >= 0 && (
                    <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-ink">{n + 1}</span>
                  )}
                  {!p.disponible && <span className="absolute bottom-1 left-1 rounded bg-bg/90 px-1 text-[10px]">vendida</span>}
                </div>
                <p className="mt-0.5 truncate text-[11px] leading-tight">
                  {corto(p.code)} {p.marca}
                </p>
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        disabled={!url || preparando || prendas === null}
        onClick={() => void (archivos ? guardar() : preparar())}
        className="tap mt-2.5 w-full rounded-[--radius-control] bg-accent py-2.5 text-label font-semibold text-accent-ink disabled:opacity-50"
      >
        {preparando ? `Bajando fotos en HD… ${avance ? `${avance.hechas}/${avance.total}` : ''}` : archivos ? `⬇️ Guardar las ${archivos.length} fotos en el celular` : `📥 Preparar carrusel (${total} fotos)`}
      </button>
      {guardadas && (
        <p className="mt-2 text-caption">
          Listo. En Instagram: <b>＋ → Publicación</b>, elige las fotos en orden (la montón primero) y toca <b>🎵 Música</b>.
        </p>
      )}
    </div>
  );
}

// ── Publicar solo ────────────────────────────────────────────────────────

function PublicarSolo({
  storeId,
  prendas,
  publicaciones,
  refrescar,
}: {
  storeId: string;
  prendas: Prenda[];
  publicaciones: Publicacion[];
  refrescar: () => Promise<void>;
}) {
  const { mostrar } = useToast();
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [pie, setPie] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [prueba, setPrueba] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from('ig_ajustes')
        .select('activo, horas, pie, hl_account_id')
        .eq('store_id', storeId)
        .maybeSingle();
      let fila = data as Ajustes | null;
      if (!fila) {
        const { data: nueva } = await supabase
          .from('ig_ajustes')
          .insert({ store_id: storeId })
          .select('activo, horas, pie, hl_account_id')
          .single();
        fila = nueva as Ajustes | null;
      }
      if (vivo && fila) {
        setAjustes(fila);
        setPie(fila.pie);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [storeId]);

  const guardar = async (cambios: Partial<Ajustes>) => {
    if (!ajustes) return;
    const antes = ajustes;
    setAjustes({ ...ajustes, ...cambios });
    const { error } = await createClient()
      .from('ig_ajustes')
      .update({ ...cambios, updated_at: new Date().toISOString() })
      .eq('store_id', storeId);
    if (error) {
      setAjustes(antes);
      mostrar(error.message);
    } else vibrar();
  };

  const yaSalieron = useMemo(() => new Set(publicaciones.map((p) => p.item_id).filter(Boolean)), [publicaciones]);
  // La misma regla que usa la Función Edge: disponible, foto de modelo + más
  // fotos, marca de la lista. Las más nuevas primero.
  const fila = useMemo(
    () =>
      prendas.filter(
        (p) => p.status === 'available' && p.conModelo && !p.soloMonton && p.fotos.length >= 2 && !yaSalieron.has(p.id),
      ),
    [prendas, yaSalieron],
  );
  const primera = fila[0] ?? null;
  const publicadas = publicaciones.filter((p) => p.item_id && p.estado === 'publicada').length;

  const llamar = async (accion: 'borrador' | 'ahora') => {
    setOcupado(accion);
    const { data, error } = await createClient().functions.invoke('instagram-publicar', { body: { accion, storeId } });
    setOcupado(null);
    const r = data as { ok?: boolean; motivo?: string; error?: string; prenda?: string; fotos?: number } | null;
    if (error || !r?.ok) {
      mostrar(r?.motivo ?? r?.error ?? 'No se pudo');
    } else if (accion === 'borrador') {
      setPrueba(`Quedó como BORRADOR en HighLevel (no salió en Instagram): ${corto(r.prenda ?? '')}, ${r.fotos} fotos.`);
    } else {
      vibrar();
      mostrar(`📤 ${corto(r.prenda ?? '')} subida a Instagram`);
    }
    await refrescar();
  };

  const devolver = async (id: string) => {
    const { error } = await createClient().from('ig_publicaciones').delete().eq('id', id);
    if (error) mostrar(error.message);
    await refrescar();
  };

  if (!ajustes) return <p className="py-16 text-center text-label text-muted">Cargando…</p>;

  return (
    <>
      <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-title leading-tight">Publicar solo</h2>
            <p className="text-caption text-muted">
              {ajustes.activo
                ? `Prendido: sale 1 prenda a las ${ajustes.horas.map((h) => `${h}:00`).join(', ')}`
                : 'Apagado: no sale nada hasta que lo prendas'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ajustes.activo}
            onClick={() => void guardar({ activo: !ajustes.activo })}
            className={`tap relative h-8 w-14 shrink-0 rounded-full transition-colors ${ajustes.activo ? 'bg-accent' : 'bg-line'}`}
            aria-label="Publicar solo"
          >
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-bg shadow transition-all ${ajustes.activo ? 'left-7' : 'left-1'}`} />
          </button>
        </div>
        {ajustes.activo && publicadas === 0 && (
          <p className="mt-2 rounded-[--radius-control] bg-accent-soft p-2 text-caption">
            Ojo: todavía no salió ninguna. Si quieres ver cómo queda antes, usa «Probar sin publicar».
          </p>
        )}

        <p className="mt-3 text-caption text-muted">Horas (una prenda por hora marcada)</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {HORAS.map((h) => {
            const on = ajustes.horas.includes(h);
            return (
              <button
                key={h}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const horas = on ? ajustes.horas.filter((x) => x !== h) : [...ajustes.horas, h].sort((a, b) => a - b);
                  if (horas.length === 0) {
                    mostrar('Deja al menos una hora');
                    return;
                  }
                  void guardar({ horas });
                }}
                className={`tap min-w-11 rounded-full border px-2.5 py-1.5 text-caption ${on ? 'border-accent bg-accent-soft font-semibold' : 'border-line bg-bg'}`}
              >
                {h}h
              </button>
            );
          })}
        </div>

        <label htmlFor="pie-ig" className="mt-3 block text-caption text-muted">
          Última línea del texto
        </label>
        <textarea
          id="pie-ig"
          value={pie}
          onChange={(e) => setPie(e.target.value)}
          onBlur={() => pie.trim() && pie !== ajustes.pie && void guardar({ pie: pie.trim() })}
          rows={2}
          maxLength={300}
          className="mt-1 w-full rounded-[--radius-control] border border-line bg-bg p-2 text-[16px]"
        />
      </section>

      <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-3">
        <h2 className="text-title leading-tight">Sale la próxima</h2>
        <p className="text-caption text-muted">
          Quedan {fila.length} prendas en la fila · ya salieron {publicadas}
        </p>
        {primera ? (
          <div className="mt-2 flex gap-3">
            <div className="w-28 shrink-0">
              <div className="aspect-[3/4] overflow-hidden rounded-[--radius-control] bg-bg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlMediana(primera.fotos[0]?.thumb) ?? ''} alt="" className="h-full w-full object-cover" />
              </div>
              <p className="mt-0.5 text-[11px] text-muted">
                {corto(primera.code)} · {Math.min(primera.fotos.length, 10)} fotos
              </p>
            </div>
            <pre className="min-w-0 flex-1 whitespace-pre-wrap font-sans text-label">
              {textoDePublicacion(primera.marca, primera.talla, ajustes.pie || PIE_POR_DEFECTO)}
            </pre>
          </div>
        ) : (
          <p className="py-4 text-label text-muted">No queda ninguna prenda que cumpla la regla.</p>
        )}
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!primera || ocupado !== null}
            onClick={() => void llamar('borrador')}
            className="tap rounded-[--radius-control] border border-line bg-bg py-2.5 text-caption disabled:opacity-50"
          >
            {ocupado === 'borrador' ? 'Probando…' : '🧪 Probar sin publicar'}
          </button>
          <button
            type="button"
            disabled={!primera || ocupado !== null}
            onClick={() => {
              if (!confirmar) {
                setConfirmar(true);
                return;
              }
              setConfirmar(false);
              void llamar('ahora');
            }}
            className="tap rounded-[--radius-control] bg-accent py-2.5 text-caption font-semibold text-accent-ink disabled:opacity-50"
          >
            {ocupado === 'ahora' ? 'Subiendo…' : confirmar ? '¿Seguro? Toca otra vez' : '📤 Publicar 1 ahora'}
          </button>
        </div>
        {prueba && <p className="mt-2 text-caption">{prueba}</p>}

        {fila.length > 1 && (
          <>
            <p className="mt-4 text-caption text-muted">Después vienen</p>
            <div className="mt-1 grid grid-cols-5 gap-1.5 sm:grid-cols-8">
              {fila.slice(1, 21).map((p) => (
                <div key={p.id}>
                  <div className="aspect-[3/4] overflow-hidden rounded-[--radius-control] bg-bg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={urlMediana(p.fotos[0]?.thumb) ?? ''} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </div>
                  <p className="mt-0.5 truncate text-[10px] leading-tight">{p.marca}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {publicaciones.length > 0 && (
        <section className="mt-4">
          <h2 className="text-title">Historial</h2>
          <ul className="mt-2 divide-y divide-line rounded-[--radius-card] border border-line bg-surface">
            {publicaciones.slice(0, 40).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 p-2.5">
                <div className="min-w-0">
                  <p className="text-label">
                    {p.estado === 'publicada' ? '📤' : p.estado === 'error' ? '⚠️' : '⏳'}{' '}
                    {p.code ? corto(p.code) : p.monton_id ? 'Foto montón' : '—'} · {p.texto?.split('\n')[0] ?? ''}
                  </p>
                  <p className="truncate text-caption text-muted">
                    {fecha(p.created_at)} · {p.origen === 'auto' ? 'sola' : 'a mano'}
                    {p.error ? ` · ${p.error}` : ''}
                  </p>
                </div>
                {p.estado === 'error' && (
                  <button type="button" onClick={() => void devolver(p.id)} className="tap shrink-0 rounded-full border border-line px-2.5 py-1 text-caption">
                    Volver a la fila
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
