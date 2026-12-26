'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';

import { TIPOS_PRENDA } from '@/lib/data/agente';
import { firmarFotos } from '@/lib/data/inventory';
import { urlMediana } from '@/lib/fotos';
import { guardarFotoDeModelo, leerBancoDeModelos, miniaturaDeModelo } from '@/lib/photos/foto-modelo';
import { aJpeg, prepararFotoHd, selloDeSubida } from '@/lib/photos/prepare';
import { createClient } from '@/lib/supabase/client';

import { FotosDeModelo } from './FotosDeModelo';
import { useToast, vibrar } from './Toast';

/**
 * Fotos de modelo: en masa o a mano (26/12/2026).
 *
 *   · Elegir  → toca cada prenda con el «pincel»: IA mujer, IA hombre o a mano.
 *   · A mano  → la pantalla de siempre, solo con las apartadas.
 *   · Revisar → lo que hizo la IA; nada entra a la prenda sin el ✅.
 *   · Modelos → el banco de personas, separado en mujeres y hombres.
 *
 * La tanda la hace el servidor (Función Edge `fotos-modelo-tanda`), así que
 * sigue aunque se cierre la app.
 */

type Pestana = 'elegir' | 'mano' | 'revisar' | 'modelos';
type Genero = 'dama' | 'varon';
type Pincel = Genero | 'mano' | 'borrar';
type Estado = 'elegida' | 'en_cola' | 'generando' | 'lista' | 'error';

interface Fila {
  item_id: string;
  modo: 'masiva' | 'manual';
  estado: Estado;
  resultado_path: string | null;
  nota: string | null;
  error: string | null;
  updated_at: string;
}

interface Prenda {
  id: string;
  code: string;
  genero: string | null;
  desc: string;
  tipo: string | null;
  mini: string | null;
}

const PINCELES: Array<{ id: Pincel; emoji: string; texto: string }> = [
  { id: 'dama', emoji: '👩', texto: 'IA mujer' },
  { id: 'varon', emoji: '👨', texto: 'IA hombre' },
  { id: 'mano', emoji: '✋', texto: 'A mano' },
  { id: 'borrar', emoji: '⭕', texto: 'Quitar' },
];

const PAGINA = 1000;

function corto(code: string): string {
  const n = code.match(/(\d+)$/)?.[1];
  return n ? `#${Number(n)}` : code;
}

/** Una generación cortada se queda «generando»: pasado un rato se muestra como error. */
function estadoReal(f: Fila, ahora: number): Estado {
  return f.estado === 'generando' && ahora - new Date(f.updated_at).getTime() > 10 * 60_000 ? 'error' : f.estado;
}

export function FotosModeloTabs({ storeId, inicial }: { storeId: string; inicial: string | null }) {
  const { mostrar } = useToast();
  // Desde la ficha de una prenda se entra directo a hacerla a mano, como siempre.
  const [pestana, setPestana] = useState<Pestana>(inicial ? 'mano' : 'elegir');
  const [prendas, setPrendas] = useState<Prenda[] | null>(null);
  const [filas, setFilas] = useState<Map<string, Fila>>(new Map());
  const [ahora, setAhora] = useState(0);

  const leerFilas = useCallback(async () => {
    const { data, error } = await createClient()
      .from('fotos_modelo_cola')
      .select('item_id, modo, estado, resultado_path, nota, error, updated_at')
      .eq('store_id', storeId)
      .order('updated_at')
      .limit(PAGINA);
    if (error) throw new Error(error.message);
    return new Map(((data ?? []) as Fila[]).map((f) => [f.item_id, f]));
  }, [storeId]);

  const leerPrendas = useCallback(async () => {
    const { data, error } = await createClient()
      .from('items')
      .select('id, code, gender, ai_tipo, ai_desc, item_photos(position, thumb_path)')
      .eq('store_id', storeId)
      .eq('status', 'available')
      .eq('con_modelo', false)
      .is('deleted_at', null)
      .or('ai_tipo.is.null,ai_tipo.not.in.(accesorio,zapatilla)')
      .order('created_at', { ascending: false })
      .order('code', { ascending: false })
      .limit(PAGINA);
    if (error) throw new Error(error.message);
    return (data ?? []).map((f): Prenda => {
      const fotos = ((f.item_photos ?? []) as Array<{ position: number; thumb_path: string | null }>)
        .slice()
        .sort((a, b) => a.position - b.position);
      const thumb = fotos[0]?.thumb_path;
      return {
        id: f.id as string,
        code: f.code as string,
        genero: (f.gender as string | null) ?? null,
        desc: (f.ai_desc as string | null) ?? '',
        tipo: (f.ai_tipo as string | null) ?? null,
        mini: urlMediana(thumb && thumb !== 'x' ? thumb : null),
      };
    });
  }, [storeId]);

  const refrescar = useCallback(async () => {
    try {
      const [p, f] = await Promise.all([leerPrendas(), leerFilas()]);
      setPrendas(p);
      setFilas(f);
      setAhora(Date.now());
    } catch (e) {
      mostrar(e instanceof Error ? e.message : 'No se pudo cargar');
    }
  }, [leerPrendas, leerFilas, mostrar]);

  useEffect(() => {
    const t = setTimeout(() => void refrescar(), 0);
    return () => clearTimeout(t);
  }, [refrescar, pestana]);

  const visibles = useMemo(() => new Set((prendas ?? []).map((p) => p.id)), [prendas]);
  const vivas = useMemo(() => [...filas.values()].filter((f) => visibles.has(f.item_id)), [filas, visibles]);
  const deEstado = (...e: Estado[]) => vivas.filter((f) => f.modo === 'masiva' && e.includes(estadoReal(f, ahora)));
  const trabajando = deEstado('en_cola', 'generando').length;
  const idsAMano = useMemo(() => vivas.filter((f) => f.modo === 'manual').map((f) => f.item_id), [vivas]);
  const porRevisar = deEstado('lista', 'error');

  // Mientras la IA trabaja, el avance se actualiza solo.
  useEffect(() => {
    if (trabajando === 0) return;
    const t = setInterval(() => {
      void leerFilas()
        .then((f) => {
          setFilas(f);
          setAhora(Date.now());
        })
        .catch(() => undefined);
    }, 10_000);
    return () => clearInterval(t);
  }, [trabajando, leerFilas]);

  const barra = (
    <nav className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Fotos de modelo">
      {(
        [
          ['elegir', 'Elegir', 0],
          ['mano', '✋ A mano', idsAMano.length],
          ['revisar', '✅ Revisar', porRevisar.length],
          ['modelos', '🧍 Modelos', 0],
        ] as Array<[Pestana, string, number]>
      ).map(([id, texto, n]) => (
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
          {n > 0 && ` (${n})`}
        </button>
      ))}
    </nav>
  );

  if (pestana === 'mano') {
    return (
      <FotosDeModelo
        // Al cambiar las apartadas se arma de nuevo la lista.
        key={inicial ?? (prendas ? idsAMano.join() : 'cargando')}
        storeId={storeId}
        inicial={inicial}
        soloIds={inicial ? undefined : idsAMano}
        pestanas={barra}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-40 pt-safe">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-bg/95 py-3 backdrop-blur">
        <Link href="/" className="tap text-label text-muted">
          ‹ Salir
        </Link>
        <p className="text-label font-semibold" role="status">
          {prendas === null ? 'Cargando…' : trabajando > 0 ? `✨ La IA está haciendo ${trabajando}` : `Faltan ${prendas.length}`}
        </p>
        <span className="w-12" />
      </header>
      {barra}
      {pestana === 'elegir' && (
        <Elegir storeId={storeId} prendas={prendas} setPrendas={setPrendas} filas={filas} setFilas={setFilas} ahora={ahora} refrescar={refrescar} />
      )}
      {pestana === 'revisar' && (
        <Revisar storeId={storeId} prendas={prendas ?? []} filas={porRevisar} ahora={ahora} trabajando={trabajando} refrescar={refrescar} />
      )}
      {pestana === 'modelos' && <Banco storeId={storeId} />}
    </div>
  );
}

// ── Elegir ─────────────────────────────────────────────────────────────

function Elegir({
  storeId,
  prendas,
  setPrendas,
  filas,
  setFilas,
  ahora,
  refrescar,
}: {
  storeId: string;
  prendas: Prenda[] | null;
  setPrendas: Dispatch<SetStateAction<Prenda[] | null>>;
  filas: Map<string, Fila>;
  setFilas: Dispatch<SetStateAction<Map<string, Fila>>>;
  ahora: number;
  refrescar: () => Promise<void>;
}) {
  const { mostrar } = useToast();
  const [pincel, setPincel] = useState<Pincel>('dama');
  const [tipo, setTipo] = useState<string | null>(null);
  const [soloSinElegir, setSoloSinElegir] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [guardando, setGuardando] = useState(0);

  const lista = (prendas ?? []).filter((p) => (!tipo || p.tipo === tipo) && (!soloSinElegir || !filas.has(p.id)));
  const elegidas = (prendas ?? []).filter((p) => {
    const f = filas.get(p.id);
    return f?.modo === 'masiva' && f.estado === 'elegida';
  });

  const marcar = async (p: Prenda) => {
    const previa = filas.get(p.id);
    if (previa?.modo === 'masiva' && ['en_cola', 'generando', 'lista'].includes(estadoReal(previa, ahora))) {
      mostrar(previa.estado === 'lista' ? 'Ya está lista: mírala en Revisar' : 'La IA ya la está haciendo');
      return;
    }
    const generoPrevio = p.genero;
    const nueva: Fila | null =
      pincel === 'borrar'
        ? null
        : {
            item_id: p.id,
            modo: pincel === 'mano' ? 'manual' : 'masiva',
            estado: 'elegida',
            resultado_path: null,
            nota: previa?.nota ?? null,
            error: null,
            updated_at: new Date().toISOString(),
          };
    const poner = (fila: Fila | null | undefined, genero: string | null) => {
      setFilas((m) => {
        const copia = new Map(m);
        if (fila) copia.set(p.id, fila);
        else copia.delete(p.id);
        return copia;
      });
      setPrendas((l) => l && l.map((x) => (x.id === p.id ? { ...x, genero } : x)));
    };
    // Se ve al toque; si el servidor lo rechaza, vuelve como estaba.
    const esGenero = pincel === 'dama' || pincel === 'varon';
    poner(nueva, esGenero ? pincel : generoPrevio);
    setGuardando((n) => n + 1);
    try {
      const supabase = createClient();
      if (esGenero && generoPrevio !== pincel) {
        const { error } = await supabase.from('items').update({ gender: pincel }).eq('id', p.id);
        if (error) throw error;
      }
      const { error } = nueva
        ? await supabase
            .from('fotos_modelo_cola')
            .upsert({ ...nueva, store_id: storeId, intentos: 0 }, { onConflict: 'item_id' })
        : await supabase.from('fotos_modelo_cola').delete().eq('item_id', p.id);
      if (error) throw error;
    } catch {
      poner(previa, generoPrevio);
      mostrar(`No se guardó ${corto(p.code)}. Tócala otra vez.`);
    } finally {
      setGuardando((n) => n - 1);
    }
  };

  const empezar = async () => {
    setEnviando(true);
    try {
      const supabase = createClient();
      // Sin personas en el banco la tanda fallaría entera: se avisa antes.
      const banco = await leerBancoDeModelos(supabase, storeId);
      for (const g of ['dama', 'varon'] as const) {
        if (!elegidas.some((p) => (p.genero === 'dama' ? 'dama' : 'varon') === g)) continue;
        if (!banco.some((m) => m.genero === g)) {
          mostrar(`Primero sube fotos de ${g === 'dama' ? 'mujeres' : 'hombres'} en «Modelos»`);
          return;
        }
      }
      const { error } = await supabase
        .from('fotos_modelo_cola')
        .update({ estado: 'en_cola', intentos: 0, error: null, updated_at: new Date().toISOString() })
        .in('item_id', elegidas.map((p) => p.id))
        .eq('modo', 'masiva')
        .eq('estado', 'elegida');
      if (error) throw error;
      vibrar();
      mostrar('✨ Empezó. Puedes cerrar la app.');
      await refrescar();
    } catch {
      mostrar('No se pudo empezar. Prueba otra vez.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <p className="mt-3 text-label">
        Elige una opción y toca las prendas. <span className="text-muted">Lo que marques «IA» se hace solo.</span>
      </p>
      <div className="sticky top-[49px] z-10 -mx-4 mt-2 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur">
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Qué marcar">
          {PINCELES.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={pincel === b.id}
              onClick={() => setPincel(b.id)}
              className={`tap rounded-[--radius-control] border py-2 text-center text-caption ${
                pincel === b.id ? 'border-accent bg-accent-soft font-semibold' : 'border-line bg-surface'
              }`}
            >
              <span className="block text-title leading-tight">{b.emoji}</span>
              {b.texto}
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          onClick={() => setSoloSinElegir((v) => !v)}
          aria-pressed={soloSinElegir}
          className={`tap shrink-0 rounded-full border px-3 py-1.5 text-caption ${soloSinElegir ? 'border-accent bg-accent-soft font-medium' : 'border-line bg-bg'}`}
        >
          Sin elegir
        </button>
        {[{ tipo: null as string | null, etiqueta: 'Toda la ropa', emoji: '👕' }, ...TIPOS_PRENDA]
          .filter((t) => t.tipo !== 'accesorio' && t.tipo !== 'zapatilla')
          .map((t) => (
            <button
              key={t.tipo ?? 'todo'}
              type="button"
              onClick={() => setTipo(t.tipo)}
              className={`tap shrink-0 rounded-full border px-3 py-1.5 text-caption ${tipo === t.tipo ? 'border-accent bg-accent-soft font-medium' : 'border-line bg-bg'}`}
            >
              {t.emoji} {t.etiqueta}
            </button>
          ))}
      </div>

      {prendas && lista.length === 0 && <p className="py-16 text-center text-label text-muted">No hay prendas aquí 🎉</p>}
      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
        {lista.map((p) => {
          const f = filas.get(p.id);
          const e = f ? estadoReal(f, ahora) : null;
          const marca = !f
            ? null
            : f.modo === 'manual'
              ? '✋ A mano'
              : e === 'lista'
                ? '✅ Lista'
                : e === 'error'
                  ? '⚠️ Falló'
                  : e === 'en_cola' || e === 'generando'
                    ? '✨ Haciendo'
                    : p.genero === 'dama'
                      ? '👩 IA'
                      : '👨 IA';
          return (
            <button key={p.id} type="button" onClick={() => void marcar(p)} className="tap text-left" aria-label={`${corto(p.code)} ${marca ?? 'sin elegir'}`}>
              <div
                className={`relative aspect-[3/4] w-full rounded-[--radius-control] bg-line bg-cover bg-center ${marca ? 'ring-2 ring-accent ring-offset-1 ring-offset-bg' : ''}`}
                style={p.mini ? { backgroundImage: `url("${p.mini}")` } : undefined}
              >
                {marca && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-bg/95 px-2 py-0.5 text-caption font-semibold">{marca}</span>
                )}
              </div>
              <p className="mt-1 text-caption font-medium">
                {corto(p.code)}
                {!f && p.genero && <span className="text-muted"> · {p.genero === 'dama' ? 'mujer' : p.genero === 'varon' ? 'hombre' : 'unisex'}</span>}
              </p>
            </button>
          );
        })}
      </div>

      {elegidas.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
          <div className="mx-auto max-w-3xl">
            <button
              type="button"
              onClick={() => void empezar()}
              disabled={enviando || guardando > 0}
              className="tap w-full rounded-[--radius-control] bg-accent py-3.5 font-medium text-accent-ink disabled:opacity-50"
            >
              {enviando ? 'Empezando…' : `✨ Hacer ${elegidas.length} ${elegidas.length === 1 ? 'foto' : 'fotos'} con IA`}
            </button>
            <p className="mt-1.5 text-center text-caption text-muted">
              Unos {Math.max(1, Math.ceil(elegidas.length / 2))} min · gasta saldo de Replicate · tú apruebas cada una
            </p>
          </div>
        </div>
      )}
    </>
  );
}

// ── Revisar ────────────────────────────────────────────────────────────

function Revisar({
  storeId,
  prendas,
  filas,
  ahora,
  trabajando,
  refrescar,
}: {
  storeId: string;
  prendas: Prenda[];
  filas: Fila[];
  ahora: number;
  trabajando: number;
  refrescar: () => Promise<void>;
}) {
  const { mostrar } = useToast();
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const rutas = filas.map((f) => f.resultado_path).filter(Boolean).join('|');

  useEffect(() => {
    if (!rutas) return;
    let vigente = true;
    void firmarFotos(createClient(), rutas.split('|')).then((u) => {
      if (vigente) setUrls(u);
    });
    return () => {
      vigente = false;
    };
  }, [rutas]);

  const hacer = async (f: Fila, accion: 'guardar' | 'otra' | 'mano') => {
    setOcupada(f.item_id);
    const supabase = createClient();
    const codigo = corto(prendas.find((p) => p.id === f.item_id)?.code ?? '');
    try {
      if (accion === 'guardar') {
        const { data, error } = await supabase.storage.from('item-photos').download(f.resultado_path as string);
        if (error || !data) throw new Error('No se pudo bajar la foto');
        await guardarFotoDeModelo(supabase, storeId, f.item_id, new File([data], 'modelo.jpg', { type: 'image/jpeg' }));
        const { error: e2 } = await supabase.from('fotos_modelo_cola').delete().eq('item_id', f.item_id);
        if (e2) throw e2;
        vibrar([10, 40, 10]);
        mostrar(`✓ ${codigo} ya tiene foto de modelo`);
      } else {
        const { error } = await supabase
          .from('fotos_modelo_cola')
          .update({
            modo: accion === 'mano' ? 'manual' : 'masiva',
            estado: accion === 'mano' ? 'elegida' : 'en_cola',
            nota: (notas[f.item_id] ?? f.nota ?? '').trim() || null,
            resultado_path: null,
            error: null,
            intentos: 0,
            updated_at: new Date().toISOString(),
          })
          .eq('item_id', f.item_id);
        if (error) throw error;
        mostrar(accion === 'mano' ? `${codigo} pasó a «A mano»` : `🔄 ${codigo}: la hago otra vez con otro modelo`);
      }
      if (f.resultado_path) void supabase.storage.from('item-photos').remove([f.resultado_path]);
      await refrescar();
    } catch (e) {
      mostrar(e instanceof Error ? e.message : 'No se pudo. Prueba otra vez.');
    } finally {
      setOcupada(null);
    }
  };

  if (filas.length === 0) {
    return (
      <p className="py-16 text-center text-label text-muted">
        {trabajando > 0 ? `✨ La IA está haciendo ${trabajando}. Van apareciendo aquí.` : 'No hay fotos por revisar.'}
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-6">
      <p className="text-label text-muted">Compara con la prenda real: logos, color y largo.</p>
      {filas.map((f) => {
        const p = prendas.find((x) => x.id === f.item_id);
        if (!p) return null;
        const url = f.resultado_path ? urls.get(f.resultado_path) : null;
        const fallo = estadoReal(f, ahora) === 'error';
        const quieta = ocupada !== null;
        return (
          <article key={f.item_id} className="rounded-[--radius-card] border border-line bg-surface p-3">
            <p className="text-label font-semibold">
              {corto(p.code)} <span className="font-normal text-muted">· {p.genero === 'dama' ? 'mujer' : 'hombre'}</span>
            </p>
            <div className={`mt-2 grid gap-2 ${fallo ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <div
                className={`rounded-[--radius-control] bg-line bg-contain bg-center bg-no-repeat ${fallo ? 'h-40' : 'aspect-[3/4]'}`}
                style={p.mini ? { backgroundImage: `url("${p.mini}")` } : undefined}
                role="img"
                aria-label="Prenda real"
              />
              {!fallo && (
                <a href={url ?? undefined} target="_blank" rel="noreferrer" aria-label="Ver en grande">
                  <div
                    className="aspect-[3/4] rounded-[--radius-control] bg-line bg-contain bg-center bg-no-repeat"
                    style={url ? { backgroundImage: `url("${url}")` } : undefined}
                    role="img"
                    aria-label="Foto con modelo"
                  />
                </a>
              )}
            </div>
            {fallo && <p className="mt-2 text-label">⚠️ {f.error ?? 'No se pudo generar'}</p>}
            {!fallo && (
              <button
                type="button"
                disabled={quieta || !url}
                onClick={() => void hacer(f, 'guardar')}
                className="tap mt-3 w-full rounded-[--radius-control] bg-accent py-3 font-medium text-accent-ink disabled:opacity-50"
              >
                {ocupada === f.item_id ? 'Un momento…' : '✅ Guardar'}
              </button>
            )}
            <input
              type="text"
              maxLength={200}
              value={notas[f.item_id] ?? f.nota ?? ''}
              onChange={(e) => setNotas((n) => ({ ...n, [f.item_id]: e.target.value }))}
              placeholder="¿Qué corrijo? Ej: es corta, a la cintura"
              aria-label={`Nota para rehacer ${corto(p.code)}`}
              className="mt-2 w-full rounded-[--radius-control] border border-line bg-bg px-3 py-2.5 text-label"
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={quieta}
                onClick={() => void hacer(f, 'otra')}
                className="tap flex-1 rounded-[--radius-control] border border-line bg-bg py-2.5 text-label disabled:opacity-50"
              >
                🔄 Otra vez
              </button>
              <button
                type="button"
                disabled={quieta}
                onClick={() => void hacer(f, 'mano')}
                className="tap flex-1 rounded-[--radius-control] border border-line bg-bg py-2.5 text-label disabled:opacity-50"
              >
                ✋ La hago yo
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

// ── Banco de modelos ───────────────────────────────────────────────────

function Banco({ storeId }: { storeId: string }) {
  const { mostrar } = useToast();
  const [genero, setGenero] = useState<Genero>('dama');
  const [fotos, setFotos] = useState<Array<{ path: string; url: string | null }> | null>(null);
  const [subiendo, setSubiendo] = useState<{ van: number; total: number } | null>(null);
  const [porQuitar, setPorQuitar] = useState<string | null>(null);

  const leer = useCallback(
    async (g: Genero) => {
      const supabase = createClient();
      const rutas = (await leerBancoDeModelos(supabase, storeId)).filter((m) => m.genero === g).map((m) => m.path);
      // Van chiquitas: las originales pesan medio mega cada una.
      return Promise.all(rutas.map(async (path) => ({ path, url: await miniaturaDeModelo(supabase, path) })));
    },
    [storeId],
  );

  useEffect(() => {
    let vigente = true;
    void leer(genero)
      .then((l) => {
        if (vigente) setFotos(l);
      })
      .catch(() => {
        if (vigente) mostrar('No se pudieron cargar los modelos. Vuelve a entrar.');
      });
    return () => {
      vigente = false;
    };
  }, [genero, leer, mostrar]);

  const subir = async (archivos: File[]) => {
    if (archivos.length === 0) return;
    const supabase = createClient();
    let fallaron = 0;
    setSubiendo({ van: 0, total: archivos.length });
    // De una en una: son fotos grandes y el celular se queda sin memoria con varias.
    for (const [i, archivo] of archivos.entries()) {
      try {
        const hd = await prepararFotoHd(await aJpeg(archivo));
        const { error } = await supabase.storage
          .from('item-photos')
          .upload(`${storeId}/_modelos/${genero}/${selloDeSubida()}-${i}.jpg`, hd.blob, { contentType: 'image/jpeg' });
        if (error) throw error;
      } catch {
        fallaron += 1;
      }
      setSubiendo({ van: i + 1, total: archivos.length });
    }
    setSubiendo(null);
    await leer(genero)
      .then(setFotos)
      .catch(() => undefined);
    mostrar(fallaron ? `${fallaron} no se pudieron subir` : '✓ Modelos guardados');
  };

  const quitar = async (path: string) => {
    if (porQuitar !== path) {
      setPorQuitar(path);
      return;
    }
    setPorQuitar(null);
    const { error } = await createClient().storage.from('item-photos').remove([path]);
    if (error) mostrar('No se pudo quitar');
    else setFotos((l) => (l ?? []).filter((f) => f.path !== path));
  };

  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        {(['dama', 'varon'] as const).map((g) => (
          <button
            key={g}
            type="button"
            disabled={subiendo !== null}
            onClick={() => {
              if (g === genero) return;
              setFotos(null);
              setPorQuitar(null);
              setGenero(g);
            }}
            aria-pressed={genero === g}
            className={`tap rounded-[--radius-control] border py-2.5 text-label ${genero === g ? 'border-accent bg-accent-soft font-semibold' : 'border-line bg-surface'}`}
          >
            {g === 'dama' ? '👩 Mujeres' : '👨 Hombres'}
            {genero === g && fotos && ` (${fotos.length})`}
          </button>
        ))}
      </div>
      <p className="mt-2 text-caption text-muted">La IA usa estas fotos por turnos, para que no se repita siempre la misma persona.</p>
      <label className="tap mt-3 flex w-full cursor-pointer items-center justify-center rounded-[--radius-control] border border-dashed border-line bg-surface py-3.5 text-label">
        {subiendo ? `Subiendo ${subiendo.van} de ${subiendo.total}…` : '+ Subir fotos de modelos'}
        <input
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          disabled={subiendo !== null}
          onChange={(e) => {
            void subir([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </label>
      {fotos === null ? (
        <p className="py-10 text-center text-label text-muted">Cargando…</p>
      ) : fotos.length === 0 ? (
        <p className="py-10 text-center text-label text-muted">Todavía no hay fotos aquí.</p>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {fotos.map((f) => (
            <div key={f.path} className="relative">
              <div
                className="aspect-[3/4] rounded-[--radius-control] bg-line bg-cover bg-center"
                style={f.url ? { backgroundImage: `url("${f.url}")` } : undefined}
              />
              <button
                type="button"
                onClick={() => void quitar(f.path)}
                className="tap absolute right-1 top-1 rounded-full bg-bg/95 px-2.5 py-1 text-caption font-medium"
                aria-label={porQuitar === f.path ? 'Confirmar: quitar este modelo' : 'Quitar este modelo'}
              >
                {porQuitar === f.path ? '¿Quitar?' : '✕'}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
