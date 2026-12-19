'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  linkLaQuiero,
  linkLasQuiero,
  linkPack,
  linkWhatsApp,
  obtenerFotosGrandes,
  type Catalogo,
  type PrendaCatalogo,
} from '@/lib/catalogo';
import { fotoDePack, nombreDePack, type Pack } from '@/lib/packs';
import { compararTallas, rangoTalla, tallaVisible } from '@/lib/tallas';

import { eventoPixel } from './PixelMeta';

const POR_PAGINA = 24;
const CLAVE_GUARDADAS = 'percha-catalogo-guardadas';

/** Secciones del catálogo, en el orden en que se recorren. */
const TIPOS: Array<{ tipo: string; etiqueta: string }> = [
  { tipo: 'polera', etiqueta: 'Poleras' },
  { tipo: 'casaca', etiqueta: 'Casacas' },
  { tipo: 'polo', etiqueta: 'Polos' },
  { tipo: 'camisa', etiqueta: 'Camisas' },
  { tipo: 'short', etiqueta: 'Shorts' },
  { tipo: 'jean', etiqueta: 'Jeans' },
  { tipo: 'pantalon', etiqueta: 'Pantalones' },
  { tipo: 'vestido', etiqueta: 'Vestidos' },
  { tipo: 'falda', etiqueta: 'Faldas' },
  { tipo: 'zapatilla', etiqueta: 'Zapatillas' },
  { tipo: 'accesorio', etiqueta: 'Accesorios' },
];

/** Paleta de colores para filtrar (familias que reconoce la foto). */
const COLORES: Array<{ id: string; etiqueta: string; hex: string }> = [
  { id: 'negro', etiqueta: 'Negro', hex: '#111111' },
  { id: 'blanco', etiqueta: 'Blanco', hex: '#ffffff' },
  { id: 'gris', etiqueta: 'Gris', hex: '#a3a3a3' },
  { id: 'beige', etiqueta: 'Beige', hex: '#d8c7a6' },
  { id: 'marron', etiqueta: 'Marrón', hex: '#7a4b2a' },
  { id: 'azul', etiqueta: 'Azul', hex: '#2f4f8f' },
  { id: 'verde', etiqueta: 'Verde', hex: '#3f6b4a' },
  { id: 'rojo', etiqueta: 'Rojo', hex: '#b3262d' },
  { id: 'rosado', etiqueta: 'Rosado', hex: '#f0a8c0' },
  { id: 'morado', etiqueta: 'Morado', hex: '#7b5ea7' },
  { id: 'amarillo', etiqueta: 'Amarillo', hex: '#efc93b' },
  { id: 'naranja', etiqueta: 'Naranja', hex: '#e8792b' },
];

const GENEROS: Array<{ id: 'dama' | 'varon'; etiqueta: string }> = [
  { id: 'dama', etiqueta: 'Mujer' },
  { id: 'varon', etiqueta: 'Hombre' },
];

type Orden = 'nuevas' | 'menor' | 'mayor';
const ETIQUETA_ORDEN: Record<Orden, string> = { nuevas: 'Más nuevas', menor: 'Menor precio', mayor: 'Mayor precio' };

const ETIQUETA_COLOR = new Map(COLORES.map((c) => [c.id, c.etiqueta]));

/** 'Poleras' → 'Polera', 'Pantalones' → 'Pantalón'. */
const SINGULAR: Record<string, string> = {
  polera: 'Polera',
  casaca: 'Casaca',
  polo: 'Polo',
  camisa: 'Camisa',
  short: 'Short',
  jean: 'Jean',
  pantalon: 'Pantalón',
  vestido: 'Vestido',
  falda: 'Falda',
  zapatilla: 'Zapatillas',
  accesorio: 'Accesorio',
};

const tipoDe = (p: PrendaCatalogo) => SINGULAR[p.tipo ?? ''] ?? p.categoria ?? null;
const titulo = (p: PrendaCatalogo) => p.marca ?? tipoDe(p) ?? 'Prenda vintage';
/** "Polera · Gris": corto y parejo en todas las tarjetas. */
const subtitulo = (p: PrendaCatalogo) =>
  [p.marca ? tipoDe(p) : null, ETIQUETA_COLOR.get(p.color ?? '')].filter(Boolean).join(' · ') || 'Pieza única';

/**
 * Catálogo para clientes.
 *
 * Una vitrina blanca y limpia: las prendas (con la foto de modelo primero)
 * son todo el color. Se recorre por tipo de prenda y por talla (las dos
 * filas fijas de arriba), se filtra por color y para quién, y cada prenda se pide por WhatsApp con su código ya
 * escrito. Las guardadas con el corazón se pueden pedir todas juntas.
 */
export function CatalogoCliente({
  catalogo,
  slug,
  promo = null,
  packs = [],
  cierre = null,
  cerradoInicial = false,
}: {
  catalogo: Catalogo;
  slug: string;
  /** Promo vigente de envío gratis ("Envío gratis llevando 2 prendas o más · …"), o null. */
  promo?: string | null;
  /** Outfits armados con prendas del catálogo; cada uno se ve mientras todas sus prendas sigan libres. */
  packs?: Pack[];
  /** Catálogo temporal: fecha y hora (ISO) en que cierra. Muestra la cuenta regresiva y, al llegar, se cierra. */
  cierre?: string | null;
  /** El servidor ya vio que el catálogo cerró (evita que se asome un instante). */
  cerradoInicial?: boolean;
}) {
  const { tienda } = catalogo;
  const cerrado = useCerrado(cierre, cerradoInicial);
  // "prendas" = el catálogo de siempre; "packs" = los outfits armados.
  const [vista, setVista] = useState<'prendas' | 'packs'>('prendas');
  const [nivelPack, setNivelPack] = useState<'todos' | 'clasico' | 'premium'>('todos');
  // XXL y 2XL son la misma talla; "One Size" se muestra como "Única".
  const prendas = useMemo(
    () => catalogo.prendas.map((p) => (p.talla ? { ...p, talla: tallaVisible(p.talla) } : p)),
    [catalogo.prendas],
  );

  const [tipo, setTipo] = useState<string | null>(null);
  const [talla, setTalla] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [genero, setGenero] = useState<'dama' | 'varon' | null>(null);
  const [marca, setMarca] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [orden, setOrden] = useState<Orden>('nuevas');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [visibles, setVisibles] = useState(POR_PAGINA);
  const [abierta, setAbierta] = useState<PrendaCatalogo | null>(null);
  const [guardadas, setGuardadas] = useState<string[]>([]);
  const [soloGuardadas, setSoloGuardadas] = useState(false);

  const porCodigo = useMemo(() => new Map(prendas.map((p) => [p.codigo, p])), [prendas]);

  // ── Guardadas (corazón): viven en el celular del cliente ───────────────
  useEffect(() => {
    try {
      const previas = JSON.parse(localStorage.getItem(`${CLAVE_GUARDADAS}:${slug}`) ?? '[]');
      // Se lee después de pintar: el servidor no conoce lo guardado en este celular.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(previas)) setGuardadas(previas.filter((c) => typeof c === 'string'));
    } catch {
      /* sin memoria: empieza vacío */
    }
  }, [slug]);

  const alternarGuardada = useCallback(
    (codigo: string) => {
      setGuardadas((previas) => {
        const nuevas = previas.includes(codigo) ? previas.filter((c) => c !== codigo) : [...previas, codigo];
        try {
          localStorage.setItem(`${CLAVE_GUARDADAS}:${slug}`, JSON.stringify(nuevas));
        } catch {
          /* sin memoria */
        }
        return nuevas;
      });
    },
    [slug],
  );

  // Las guardadas que ya se vendieron dejan de contar.
  const guardadasVivas = useMemo(
    () => guardadas.map((c) => porCodigo.get(c)).filter((p): p is PrendaCatalogo => Boolean(p)),
    [guardadas, porCodigo],
  );

  // ── Abrir una prenda: queda en la dirección para compartirla y para que
  //    el botón "atrás" del celular cierre la ficha en vez de salir ────────
  const abrir = useCallback((p: PrendaCatalogo) => {
    setAbierta(p);
    eventoPixel('ViewContent', { content_ids: [p.codigo], content_type: 'product', value: p.precio, currency: 'PEN' });
    const url = new URL(window.location.href);
    url.searchParams.set('p', p.codigo);
    window.history.pushState({ prenda: p.codigo }, '', url);
  }, []);

  const cerrar = useCallback(() => {
    setAbierta(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('p')) {
      url.searchParams.delete('p');
      window.history.replaceState({}, '', url);
    }
  }, []);

  useEffect(() => {
    const desdeDireccion = () => {
      const codigo = new URL(window.location.href).searchParams.get('p');
      setAbierta(codigo ? (porCodigo.get(codigo.toUpperCase()) ?? null) : null);
    };
    desdeDireccion();
    window.addEventListener('popstate', desdeDireccion);
    return () => window.removeEventListener('popstate', desdeDireccion);
  }, [porCodigo]);

  // ── Opciones de los filtros: solo lo que de verdad hay ─────────────────
  // Con una talla elegida, cada tipo cuenta solo las prendas de esa talla y
  // los que no tienen ninguna se esconden: así nunca se llega a una lista vacía.
  const tipos = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const p of prendas) {
      if (p.tipo && (!talla || p.talla === talla)) cuenta.set(p.tipo, (cuenta.get(p.tipo) ?? 0) + 1);
    }
    return TIPOS.filter((t) => cuenta.has(t.tipo) || t.tipo === tipo).map((t) => ({
      ...t,
      total: cuenta.get(t.tipo) ?? 0,
    }));
  }, [prendas, talla, tipo]);

  const enTipo = useMemo(() => (tipo ? prendas.filter((p) => p.tipo === tipo) : prendas), [prendas, tipo]);

  /** Tallas del tipo elegido, de menor a mayor, con cuántas prendas hay de cada una. */
  const tallas = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const p of enTipo) if (p.talla) cuenta.set(p.talla, (cuenta.get(p.talla) ?? 0) + 1);
    if (talla && !cuenta.has(talla)) cuenta.set(talla, 0);
    return [...cuenta.keys()].sort(compararTallas).map((t) => ({ talla: t, total: cuenta.get(t)! }));
  }, [enTipo, talla]);
  const colores = useMemo(() => {
    const presentes = new Set(enTipo.map((p) => p.color).filter(Boolean));
    return COLORES.filter((c) => presentes.has(c.id));
  }, [enTipo]);
  const marcas = useMemo(
    () =>
      [...new Set(enTipo.map((p) => p.marca).filter((m): m is string => !!m))].sort((a, b) =>
        a.localeCompare(b, 'es'),
      ),
    [enTipo],
  );
  const hayGeneros = enTipo.some((p) => p.genero === 'dama' || p.genero === 'varon');

  const filtradas = useMemo(() => {
    const palabras = busqueda
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/\s+/)
      .filter(Boolean);
    const guardadasSet = new Set(guardadas);
    const lista = enTipo.filter((p) => {
      if (soloGuardadas && !guardadasSet.has(p.codigo)) return false;
      if (talla && p.talla !== talla) return false;
      if (color && p.color !== color) return false;
      if (genero && p.genero !== genero && p.genero !== 'unisex') return false;
      if (marca && p.marca !== marca) return false;
      if (palabras.length > 0) {
        const texto = `${p.codigo} ${p.marca ?? ''} ${p.nombre ?? ''} ${p.talla ?? ''} ${p.color ?? ''} ${p.tipo ?? ''}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '');
        if (!palabras.every((palabra) => texto.includes(palabra))) return false;
      }
      return true;
    });
    if (orden === 'menor') return [...lista].sort((a, b) => a.precio - b.precio);
    if (orden === 'mayor') return [...lista].sort((a, b) => b.precio - a.precio);
    return lista;
  }, [enTipo, talla, color, genero, marca, busqueda, orden, soloGuardadas, guardadas]);

  // La talla tiene su propia fila arriba: el botón "Filtrar" cuenta lo demás.
  const activos = [color, genero, marca, busqueda].filter(Boolean).length;
  const hayFiltros = activos > 0 || soloGuardadas || Boolean(talla);

  function limpiar() {
    setTalla(null);
    setColor(null);
    setGenero(null);
    setMarca('');
    setBusqueda('');
    setSoloGuardadas(false);
    setVisibles(POR_PAGINA);
  }

  /** Si ya se bajó por la lista, vuelve al comienzo de la lista (no al logo). */
  function subirALaLista() {
    const inicio = inicioLista.current?.offsetTop ?? 0;
    if (window.scrollY > inicio) window.scrollTo({ top: inicio, behavior: 'smooth' });
  }

  function elegirTipo(nuevo: string | null) {
    setVista('prendas');
    setTipo(nuevo);
    // Un color o una marca que no existe en el tipo nuevo dejaría la lista
    // vacía. La talla se queda: solo se ven los tipos que la tienen.
    setColor(null);
    setMarca('');
    setVisibles(POR_PAGINA);
    subirALaLista();
  }

  function verPacks() {
    setVista('packs');
    irALaLista();
  }

  /** Baja (o sube) hasta donde empieza la lista, después de que se pinte el cambio. */
  function irALaLista() {
    // Con un temporizador (y no requestAnimationFrame) también funciona si la
    // pestaña quedó un momento en segundo plano.
    setTimeout(() => {
      window.scrollTo({ top: inicioLista.current?.offsetTop ?? 0, behavior: 'smooth' });
    }, 60);
  }

  /** «Todo el stock en tu talla»: toda la ropa suelta de esa talla (o toda, si no se elige una). */
  function verStock(nuevaTalla: string | null) {
    setVista('prendas');
    setTipo(null);
    setTalla(nuevaTalla);
    setColor(null);
    setGenero(null);
    setMarca('');
    setBusqueda('');
    setSoloGuardadas(false);
    setVisibles(POR_PAGINA);
    irALaLista();
  }

  function elegirTalla(nueva: string | null) {
    setVista('prendas');
    setTalla(nueva);
    setVisibles(POR_PAGINA);
    subirALaLista();
  }

  // ── Talla y tipo quedan en la dirección: se puede mandar por WhatsApp el
  //    link de "solo talla L" (…/c/av-club?talla=L) o "solo poleras" ──────
  useEffect(() => {
    const url = new URL(window.location.href);
    const pedidaTalla = url.searchParams.get('talla');
    const pedidoTipo = url.searchParams.get('tipo')?.toLowerCase();
    // Se lee después de pintar: la página se arma igual para todos.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (pedidaTalla && prendas.some((p) => p.talla === tallaVisible(pedidaTalla))) setTalla(tallaVisible(pedidaTalla));
    if (pedidoTipo && prendas.some((p) => p.tipo === pedidoTipo)) setTipo(pedidoTipo);
    // …/c/av-club?packs=1 abre directo en los packs.
    if (url.searchParams.has('packs')) setVista('packs');
    /* eslint-enable react-hooks/set-state-in-effect */
    // Solo al entrar: después manda lo que el cliente toque.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La talla elegida queda a la vista en su fila (al llegar por link puede
  // estar más a la derecha, fuera de la pantalla del celular).
  const filaTallas = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fila = filaTallas.current;
    const chip = fila?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!fila || !chip) return;
    const fuera =
      chip.offsetLeft < fila.scrollLeft || chip.offsetLeft + chip.offsetWidth > fila.scrollLeft + fila.clientWidth;
    if (fuera) {
      fila.scrollTo({ left: Math.max(0, chip.offsetLeft - (fila.clientWidth - chip.offsetWidth) / 2), behavior: 'smooth' });
    }
  }, [talla]);

  const primeraVez = useRef(true);
  useEffect(() => {
    // La primera pasada todavía no leyó la dirección: no la borra.
    if (primeraVez.current) {
      primeraVez.current = false;
      return;
    }
    const url = new URL(window.location.href);
    if (talla) url.searchParams.set('talla', talla);
    else url.searchParams.delete('talla');
    if (tipo) url.searchParams.set('tipo', tipo);
    else url.searchParams.delete('tipo');
    if (vista === 'packs') url.searchParams.set('packs', '1');
    else url.searchParams.delete('packs');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [talla, tipo, vista]);

  const conReinicio =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setVisibles(POR_PAGINA);
    };

  // ── Más prendas al llegar al final, sin botón ──────────────────────────
  const inicioLista = useRef<HTMLDivElement>(null);
  const centinela = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nodo = centinela.current;
    if (!nodo) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas[0]?.isIntersecting) setVisibles((v) => v + POR_PAGINA);
      },
      { rootMargin: '600px' },
    );
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  const nuevas = useMemo(() => prendas.filter((p) => p.nueva).slice(0, 14), [prendas]);
  const mostrarNuevas =
    vista === 'prendas' && !tipo && !hayFiltros && nuevas.length >= 4 && nuevas.length < prendas.length;

  // Un pack se muestra solo si TODAS sus prendas siguen en el catálogo:
  // al venderse una, el pack desaparece solo.
  const packsVivos = useMemo(
    () => packs.filter((pack) => pack.codigos.every((c) => porCodigo.has(c))),
    [packs, porCodigo],
  );
  const packsALaVista = nivelPack === 'todos' ? packsVivos : packsVivos.filter((p) => p.nivel === nivelPack);
  const packDesde = packsVivos.length > 0 ? Math.min(...packsVivos.map((p) => p.precio)) : null;

  // Fotos para la puerta de «todo el stock»: cuatro prendas de tipos distintos, con modelo si hay.
  const fotosStock = useMemo(() => {
    const vistos = new Set<string>();
    const elegidas: string[] = [];
    for (const grupo of [prendas.filter((p) => p.modelo), prendas]) {
      for (const p of grupo) {
        const foto = p.fotos[0];
        const clave = p.tipo ?? p.codigo;
        if (!foto || vistos.has(clave) || elegidas.includes(foto)) continue;
        vistos.add(clave);
        elegidas.push(foto);
        if (elegidas.length === 4) return elegidas;
      }
    }
    return elegidas;
  }, [prendas]);

  // Todas las tallas del stock, con cuántas prendas hay de cada una (sin importar el tipo).
  const stockPorTalla = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const p of prendas) if (p.talla) cuenta.set(p.talla, (cuenta.get(p.talla) ?? 0) + 1);
    return [...cuenta.keys()].sort(compararTallas).map((t) => ({ talla: t, total: cuenta.get(t)! }));
  }, [prendas]);
  const mostrarPacksArriba = vista === 'prendas' && !tipo && !hayFiltros && packsVivos.length > 0;

  const avisos = [
    'Piezas únicas · una de cada una',
    tienda.separa ? `Sepárala con ${tienda.simbolo}${tienda.separa}${tienda.dias ? ` · ${tienda.dias} días para completar` : ''}` : null,
    'Envíos a todo el Perú',
  ].filter((a): a is string => Boolean(a));

  if (cerrado) return <CatalogoCerrado tienda={tienda} />;

  return (
    <div data-tema="catalogo" className="min-h-dvh bg-bg text-ink">
      {/* Encabezado: el logo de la tienda, a lo ancho, sobre su propio fondo */}
      <header className={tienda.logo && tienda.logoOscuro ? 'bg-black text-white' : 'border-b border-line'}>
        <div className="px-4 pb-5 pt-safe text-center">
          {tienda.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tienda.logo} alt={tienda.nombre} className="mx-auto mt-3 h-24 w-auto max-w-[78%] object-contain sm:h-32" />
          ) : (
            <p className="cat-serif mt-6 text-[1.75rem] uppercase leading-tight tracking-[0.12em] sm:text-4xl">
              {tienda.nombre}
            </p>
          )}
        </div>
      </header>

      {cierre ? (
        <div className="bg-ink px-4 pb-4 pt-3 text-center text-bg">
          <p className="cat-etiqueta text-[0.6875rem] opacity-80">Catálogo temporal · cierra en</p>
          <Contador cierre={cierre} className="cat-serif mt-1 block text-[2.25rem] leading-none" />
        </div>
      ) : (
        <Avisos avisos={avisos} />
      )}

      <div className="px-4 pb-7 pt-7 text-center">
        <h1 className="cat-serif text-[1.6rem] leading-tight sm:text-4xl">Ropa americana original</h1>
        <p className="cat-etiqueta mt-2.5 text-muted">
          {prendas.length} {prendas.length === 1 ? 'pieza disponible' : 'piezas disponibles'} hoy
        </p>
        <div className="mx-auto mt-6 grid max-w-3xl gap-3 text-left sm:grid-cols-2">
          {packsVivos.length > 0 && (
            <button
              type="button"
              onClick={verPacks}
              className="flex items-stretch gap-3.5 overflow-hidden rounded-2xl bg-ink text-left text-bg transition-transform active:scale-[0.99]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={fotoDePack(packsVivos.find((p) => p.nivel === 'premium') ?? packsVivos[0]!)}
                alt="Pack con tote bag de regalo"
                className="w-[38%] shrink-0 object-cover"
              />
              <span className="block min-w-0 py-4 pr-4">
                <span className="cat-etiqueta block text-[0.6875rem] opacity-80">
                  🎁 Packs · {packsVivos.length} disponibles
                </span>
                <span className="cat-serif mt-1 block text-[1.4rem] leading-tight">
                  Outfit completo{packDesde ? ` desde ${tienda.simbolo}${packDesde}` : ''}
                </span>
                <span className="mt-1.5 block text-label opacity-90">Tote bag de regalo + envío gratis</span>
                <span className="cat-etiqueta mt-3 inline-block rounded-full bg-bg px-4 py-2 text-ink">Ver los packs →</span>
              </span>
            </button>
          )}
          <StockPorTalla
            total={prendas.length}
            tallas={stockPorTalla}
            fotos={fotosStock}
            temporal={Boolean(cierre)}
            onElegir={verStock}
          />
        </div>
        {packsVivos.length === 0 && promo && (
          <p className="mx-auto mt-5 inline-block max-w-full rounded-2xl bg-ink px-5 py-3 text-bg">
            <span className="cat-etiqueta block">🚚 {promo.split(' · ')[0]}</span>
            {promo.split(' · ')[1] && (
              <span className="mt-0.5 block text-caption opacity-75">
                {promo.split(' · ')[1]!.replace(/^./, (l) => l.toUpperCase())}
              </span>
            )}
          </p>
        )}
      </div>

      {/* Tipo de prenda y talla: las dos filas quedan fijas arriba al bajar */}
      <div ref={inicioLista} />
      <nav
        aria-label="Tipo de prenda y talla"
        className="sticky top-0 z-20 border-y border-line bg-bg/95 backdrop-blur"
      >
        {cierre && (
          <p className="cat-etiqueta bg-ink py-1.5 text-center text-[0.625rem] text-bg">
            ⏳ El catálogo cierra en <Contador cierre={cierre} />
          </p>
        )}
        <div className="sin-barra mx-auto flex max-w-6xl gap-6 overflow-x-auto px-4">
          <Pestana activa={vista === 'prendas' && !tipo} onClick={() => elegirTipo(null)}>
            Toda la ropa
            <span className="ml-1 font-normal tabular-nums opacity-50">{prendas.length}</span>
          </Pestana>
          {packsVivos.length > 0 && (
            <Pestana activa={vista === 'packs'} onClick={verPacks}>
              Packs
              <span className="ml-1 font-normal tabular-nums opacity-50">{packsVivos.length}</span>
            </Pestana>
          )}
          {tipos.map((t) => (
            <Pestana
              key={t.tipo}
              activa={vista === 'prendas' && tipo === t.tipo}
              onClick={() => elegirTipo(vista === 'prendas' && tipo === t.tipo ? null : t.tipo)}
            >
              {t.etiqueta}
              <span className="ml-1 font-normal tabular-nums opacity-50">{t.total}</span>
            </Pestana>
          ))}
        </div>
        {vista === 'prendas' && tallas.length > 1 && (
          <div className="border-t border-line">
            <div
              ref={filaTallas}
              role="group"
              aria-label="Talla"
              className="sin-barra relative mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto px-4 py-2.5"
            >
              <span className="cat-etiqueta shrink-0 pr-1 text-muted">Talla</span>
              <ChipTalla activa={!talla} onClick={() => elegirTalla(null)}>
                Todas
              </ChipTalla>
              {tallas.map((t) => (
                // Sin la cantidad al lado: "30 4" se confundiría con otra talla.
                <ChipTalla
                  key={t.talla}
                  activa={talla === t.talla}
                  etiqueta={`Talla ${t.talla}: ${t.total} ${t.total === 1 ? 'prenda' : 'prendas'}`}
                  onClick={() => elegirTalla(talla === t.talla ? null : t.talla)}
                >
                  {t.talla}
                </ChipTalla>
              ))}
            </div>
          </div>
        )}
      </nav>

      {mostrarPacksArriba && (
        <section aria-label="Packs con tote de regalo y envío gratis" className="mx-auto max-w-6xl pt-6">
          <div className="flex items-baseline justify-between gap-3 px-4">
            <h2 className="cat-serif text-xl">Packs: tote de regalo + envío gratis</h2>
            <button type="button" onClick={verPacks} className="cat-etiqueta shrink-0 underline underline-offset-4">
              Ver los {packsVivos.length} →
            </button>
          </div>
          <ul className="sin-barra mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4">
            {packsVivos.slice(0, 10).map((pack) => (
              <li key={pack.numero} className="w-[62%] shrink-0 snap-start sm:w-64">
                <TarjetaPack pack={pack} simbolo={tienda.simbolo} whatsapp={tienda.whatsapp} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {mostrarNuevas && (
        <section aria-label="Recién llegadas" className="mx-auto max-w-6xl pb-4 pt-6">
          <div className="flex items-baseline justify-between px-4">
            <h2 className="cat-serif text-xl">Recién llegadas</h2>
            <span className="cat-etiqueta text-muted">Desliza →</span>
          </div>
          <ul className="sin-barra mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4">
            {nuevas.map((p) => (
              <li key={p.codigo} className="w-[44%] shrink-0 snap-start sm:w-52">
                <Tarjeta
                  prenda={p}
                  simbolo={tienda.simbolo}
                  guardada={guardadas.includes(p.codigo)}
                  onGuardar={() => alternarGuardada(p.codigo)}
                  onVer={() => abrir(p)}
                  prioridad
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <main className="mx-auto max-w-6xl px-4 pb-36 pt-4">
        {vista === 'packs' ? (
          <section aria-label="Packs">
            <div className="text-center">
              <h2 className="cat-serif text-2xl">Llévate el outfit completo</h2>
              <p className="mx-auto mt-1.5 max-w-sm text-label text-muted">
                Packs armados con prendas únicas: solo existe 1 de cada uno.
              </p>
            </div>
            <div className="mx-auto mt-4 flex max-w-md items-center gap-3.5 rounded-[--radius-card] bg-ink p-3 text-bg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/packs/tote-av-club.jpg"
                alt="Tote bag AV Club Member"
                className="size-24 shrink-0 rounded-[--radius-control] object-cover"
              />
              <div className="min-w-0 text-left">
                <p className="cat-etiqueta text-[0.6875rem] opacity-80">De regalo en cada pack</p>
                <p className="cat-serif mt-0.5 text-[1.15rem] leading-tight">Tote bag AV Club Member</p>
                <p className="mt-1.5 text-caption opacity-90">🚚 Y el envío es gratis por llevar el pack completo.</p>
              </div>
            </div>
            <div className="mt-4 flex justify-center gap-2">
              {(
                [
                  ['todos', 'Todos'],
                  ['clasico', 'Clásicos'],
                  ['premium', 'Premium'],
                ] as const
              ).map(([id, etiqueta]) => (
                <ChipTalla key={id} activa={nivelPack === id} onClick={() => setNivelPack(id)}>
                  {etiqueta}
                </ChipTalla>
              ))}
            </div>
            <ul className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {packsALaVista.map((pack) => (
                <li key={pack.numero}>
                  <TarjetaPack pack={pack} simbolo={tienda.simbolo} whatsapp={tienda.whatsapp} grande />
                </li>
              ))}
            </ul>
            <div className="mx-auto mt-8 max-w-md">
              <StockPorTalla
                titulo="¿Buscas otra prenda?"
                total={prendas.length}
                tallas={stockPorTalla}
                fotos={fotosStock}
                temporal={Boolean(cierre)}
                onElegir={verStock}
              />
            </div>
          </section>
        ) : (
          <>
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-caption text-muted" role="status">
            {filtradas.length} {filtradas.length === 1 ? 'prenda' : 'prendas'}
            {talla && ` en talla ${talla}`}
            {hayFiltros && (
              <button type="button" onClick={limpiar} className="ml-2 underline underline-offset-2">
                Quitar filtros
              </button>
            )}
          </p>
          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <button
              type="button"
              onClick={() => conReinicio(setOrden)(orden === 'nuevas' ? 'menor' : orden === 'menor' ? 'mayor' : 'nuevas')}
              aria-label={`Ordenar: ${ETIQUETA_ORDEN[orden]}. Toca para cambiar.`}
              className="cat-etiqueta rounded-full border border-line bg-bg px-3 py-2"
            >
              ⇅ {ETIQUETA_ORDEN[orden]}
            </button>
            <button
              type="button"
              onClick={() => setFiltrosAbiertos((v) => !v)}
              aria-expanded={filtrosAbiertos}
              className={`cat-etiqueta rounded-full border px-3 py-2 transition-colors ${
                filtrosAbiertos || activos > 0 ? 'border-ink bg-ink text-bg' : 'border-line bg-bg'
              }`}
            >
              Filtrar{activos > 0 ? ` · ${activos}` : ''}
            </button>
          </div>
        </div>

        {filtrosAbiertos && (
          <div className="cat-funde mt-3 space-y-4 rounded-[--radius-card] border border-line p-4">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => conReinicio(setBusqueda)(e.target.value)}
              placeholder="Buscar marca, prenda o código…"
              aria-label="Buscar en el catálogo"
              className="w-full border-b border-line bg-transparent py-2 text-label outline-none placeholder:text-muted focus:border-ink"
            />

            {colores.length > 1 && (
              <Grupo titulo="Color">
                {colores.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={color === c.id}
                    aria-label={c.etiqueta}
                    title={c.etiqueta}
                    onClick={() => conReinicio(setColor)(color === c.id ? null : c.id)}
                    className={`size-8 rounded-full border transition-transform ${
                      color === c.id ? 'scale-110 border-ink ring-2 ring-ink ring-offset-2' : 'border-line'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </Grupo>
            )}

            {hayGeneros && (
              <Grupo titulo="Para">
                {GENEROS.map((g) => (
                  <Opcion
                    key={g.id}
                    activa={genero === g.id}
                    onClick={() => conReinicio(setGenero)(genero === g.id ? null : g.id)}
                  >
                    {g.etiqueta}
                  </Opcion>
                ))}
              </Grupo>
            )}

            {marcas.length > 1 && (
              <Grupo titulo="Marca">
                <select
                  value={marca}
                  onChange={(e) => conReinicio(setMarca)(e.target.value)}
                  aria-label="Marca"
                  className="w-full max-w-xs rounded-[--radius-control] border border-line bg-bg px-3 py-2 text-label"
                >
                  <option value="">Todas las marcas</option>
                  {marcas.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Grupo>
            )}
          </div>
        )}

        {filtradas.length === 0 ? (
          <div className="py-20 text-center">
            <p className="cat-serif text-2xl">No hay prendas así ahora</p>
            <p className="mx-auto mt-2 max-w-xs text-label text-muted">
              Prueba con otra talla o color. Llega ropa nueva todas las semanas.
            </p>
            {hayFiltros && (
              <button
                type="button"
                onClick={limpiar}
                className="cat-etiqueta mt-5 rounded-full border border-ink px-5 py-3"
              >
                Ver todo
              </button>
            )}
          </div>
        ) : (
          <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
            {filtradas.slice(0, visibles).map((p, i) => (
              <li key={p.codigo} className="cat-aparece" style={{ animationDelay: `${(i % POR_PAGINA) * 25}ms` }}>
                <Tarjeta
                  prenda={p}
                  simbolo={tienda.simbolo}
                  guardada={guardadas.includes(p.codigo)}
                  onGuardar={() => alternarGuardada(p.codigo)}
                  onVer={() => abrir(p)}
                  prioridad={i < 4 && !mostrarNuevas}
                />
              </li>
            ))}
          </ul>
        )}

          </>
        )}

        <div ref={centinela} className="h-px" />

        <footer className="mt-16 border-t border-line pt-8 text-center">
          <p className="cat-serif text-xl">¿Cómo comprar?</p>
          <ol className="mx-auto mt-4 grid max-w-2xl gap-4 text-label text-muted sm:grid-cols-3">
            <li>
              <span className="cat-etiqueta block text-ink">1 · Elige</span>
              Toca la prenda que te gusta y pídela por WhatsApp.
            </li>
            <li>
              <span className="cat-etiqueta block text-ink">2 · Sepárala</span>
              {tienda.separa
                ? `Con ${tienda.simbolo}${tienda.separa} es tuya${tienda.dias ? `: tienes ${tienda.dias} días para completar el pago` : ''}.`
                : 'Confirmamos que sigue disponible y la separamos para ti.'}
            </li>
            <li>
              <span className="cat-etiqueta block text-ink">3 · Recíbela</span>
              La enviamos a tu ciudad, a todo el Perú.
            </li>
          </ol>
          {tienda.whatsapp && (
            <a
              href={linkWhatsApp(tienda.whatsapp)}
              target="_blank"
              rel="noreferrer"
              className="cat-etiqueta mt-7 inline-block border-b border-ink pb-1"
            >
              ¿Dudas? Escríbenos por WhatsApp
            </a>
          )}
          <p className="mt-8 text-caption text-muted">
            {tienda.nombre} · Lo que ves aquí está disponible ahora.
          </p>
        </footer>
      </main>

      {/* Mirando los packs: que nadie se vaya sin saber que hay mucha más ropa suelta */}
      {vista === 'packs' && guardadasVivas.length === 0 && !abierta && (
        <div className="fija-abajo fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-4 pb-safe pt-3 backdrop-blur">
          <button
            type="button"
            onClick={() => verStock(null)}
            className="tap mx-auto flex w-full max-w-md items-center justify-center gap-2 rounded-full border-2 border-ink bg-bg text-label font-semibold"
          >
            👕 Ver las {prendas.length} prendas por talla
          </button>
        </div>
      )}

      {/* Guardadas: pedirlas todas juntas */}
      {guardadasVivas.length > 0 && !abierta && (
        <div className="cat-sube fija-abajo fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-4 pb-safe pt-3 backdrop-blur">
          {promo && (
            <p className="cat-etiqueta mx-auto mb-2 max-w-6xl text-center text-[0.6875rem]">
              🚚 {guardadasVivas.length >= 2 ? 'Tu envío es gratis' : 'Agrega 1 más y tu envío es gratis'}
            </p>
          )}
          <div className="mx-auto flex max-w-6xl items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSoloGuardadas((v) => !v);
                setVisibles(POR_PAGINA);
                window.scrollTo({ top: inicioLista.current?.offsetTop ?? 0, behavior: 'smooth' });
              }}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block truncate text-label font-semibold">
                ♥ {guardadasVivas.length} {guardadasVivas.length === 1 ? 'guardada' : 'guardadas'} ·{' '}
                {tienda.simbolo}
                {guardadasVivas.reduce((suma, p) => suma + p.precio, 0)}
              </span>
              <span className="block text-caption text-muted underline underline-offset-2">
                {soloGuardadas ? 'Ver todo el catálogo' : 'Ver mis guardadas'}
              </span>
            </button>
            {tienda.whatsapp && (
              <a
                href={linkLasQuiero(tienda.whatsapp, guardadasVivas, tienda.simbolo)}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  eventoPixel('Contact', {
                    content_ids: guardadasVivas.map((g) => g.codigo),
                    value: guardadasVivas.reduce((suma, g) => suma + g.precio, 0),
                    currency: 'PEN',
                  })
                }
                className="tap flex shrink-0 items-center gap-2 rounded-full bg-ink px-5 text-label font-semibold text-bg"
              >
                <IconoWhatsApp />
                {guardadasVivas.length === 1 ? 'La quiero' : 'Las quiero'}
              </a>
            )}
          </div>
        </div>
      )}

      {abierta && (
        <Detalle
          key={abierta.codigo}
          slug={slug}
          prenda={abierta}
          simbolo={tienda.simbolo}
          whatsapp={tienda.whatsapp}
          separa={tienda.separa}
          dias={tienda.dias}
          guardada={guardadas.includes(abierta.codigo)}
          onGuardar={() => alternarGuardada(abierta.codigo)}
          parecidas={prendas
            .filter((p) => p.codigo !== abierta.codigo && p.tipo === abierta.tipo)
            .sort((a, b) => Number(b.talla === abierta.talla) - Number(a.talla === abierta.talla))
            .slice(0, 8)}
          onVer={(p) => {
            setAbierta(p);
            const url = new URL(window.location.href);
            url.searchParams.set('p', p.codigo);
            window.history.replaceState({ prenda: p.codigo }, '', url);
          }}
          onCerrar={cerrar}
        />
      )}
    </div>
  );
}

/** true cuando ya pasó la hora de cierre del catálogo temporal. Cambia solo, sin recargar. */
function useCerrado(cierre: string | null, inicial: boolean) {
  const [cerrado, setCerrado] = useState(inicial);
  useEffect(() => {
    if (!cierre) return;
    const falta = new Date(cierre).getTime() - Date.now();
    // setTimeout no admite esperas de más de ~24 días.
    const t = setTimeout(() => setCerrado(true), Math.max(0, Math.min(falta, 2_000_000_000)));
    return () => clearTimeout(t);
  }, [cierre]);
  return cerrado;
}

/** Cuenta regresiva hasta el cierre: "23:59:08". Tiene su propio reloj para no repintar el catálogo. */
function Contador({ cierre, className = '' }: { cierre: string; className?: string }) {
  const [faltan, setFaltan] = useState<number | null>(null);
  useEffect(() => {
    const fin = new Date(cierre).getTime();
    const tic = () => setFaltan(Math.max(0, fin - Date.now()));
    // Se calcula después de pintar: el servidor no sabe qué hora es en el celular.
    tic();
    const t = setInterval(tic, 1000);
    return () => clearInterval(t);
  }, [cierre]);

  if (faltan === null) return <span className={`tabular-nums ${className}`}>--:--:--</span>;
  const s = Math.floor(faltan / 1000);
  const dos = (n: number) => String(n).padStart(2, '0');
  return (
    <span className={`tabular-nums ${className}`} aria-live="off">
      {dos(Math.floor(s / 3600))}:{dos(Math.floor((s % 3600) / 60))}:{dos(s % 60)}
    </span>
  );
}

/** Lo que se ve cuando el catálogo temporal ya cerró. */
function CatalogoCerrado({ tienda }: { tienda: Catalogo['tienda'] }) {
  return (
    <div data-tema="catalogo" className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-ink">
      <p className="cat-etiqueta text-muted">{tienda.nombre}</p>
      <h1 className="cat-serif mt-3 text-3xl leading-tight">El catálogo temporal ya cerró</h1>
      <p className="mx-auto mt-3 max-w-xs text-label text-muted">
        Estuvo abierto solo por tiempo limitado. Escríbenos y te avisamos cuando vuelva a abrir.
      </p>
      {tienda.whatsapp && (
        <a
          href={linkWhatsApp(tienda.whatsapp)}
          target="_blank"
          rel="noreferrer"
          className="tap mt-7 flex items-center gap-2 rounded-full bg-ink px-6 text-label font-semibold text-bg"
        >
          <IconoWhatsApp />
          Escríbenos por WhatsApp
        </a>
      )}
    </div>
  );
}

/**
 * «Todo el stock en tu talla»: la puerta grande a la ropa suelta. Cada talla
 * dice cuántas prendas tiene; al tocarla se abre la lista ya filtrada.
 */
function StockPorTalla({
  titulo = 'Todo el stock en tu talla',
  total,
  tallas,
  fotos,
  temporal,
  onElegir,
}: {
  titulo?: string;
  total: number;
  tallas: Array<{ talla: string; total: number }>;
  /** Fotos de prendas reales para la cabecera del bloque. */
  fotos: string[];
  temporal: boolean;
  onElegir: (talla: string | null) => void;
}) {
  // Letras y talla única arriba, bien grandes; los números (shorts, jeans) abajo.
  const letras = tallas.filter((t) => rangoTalla(t.talla) < 100);
  const numeros = tallas.filter((t) => rangoTalla(t.talla) >= 100);
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-ink bg-bg text-left">
      {fotos.length > 0 && (
        <button type="button" onClick={() => onElegir(null)} aria-label="Ver toda la ropa" className="relative block w-full">
          <span className="grid" style={{ gridTemplateColumns: `repeat(${fotos.length}, minmax(0, 1fr))` }}>
            {fotos.map((foto) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={foto} src={foto} alt="" loading="lazy" className="aspect-3/4 w-full object-cover" />
            ))}
          </span>
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-2.5 pt-8 text-left">
            <span className="cat-etiqueta text-[0.6875rem] text-white">👕 {total} prendas · todas las tallas</span>
          </span>
        </button>
      )}
     <div className="p-4">
      <p className="cat-etiqueta flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] text-muted">
        {fotos.length === 0 && <span>👕 {total} prendas sueltas</span>}
        {temporal && <span className="rounded-full bg-ink px-2 py-0.5 text-bg">Solo por 24 horas</span>}
      </p>
      <p className="cat-serif mt-1 text-[1.5rem] leading-tight">{titulo}</p>
      <p className="mt-1 text-label text-muted">Toca tu talla y mira todo lo que hay para ti:</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {letras.map((t) => (
          <button
            key={t.talla}
            type="button"
            onClick={() => onElegir(t.talla)}
            aria-label={`Talla ${t.talla}: ${t.total} prendas`}
            className="rounded-xl border border-line bg-surface px-1 py-2.5 text-center transition-colors active:bg-ink active:text-bg"
          >
            <span className="block text-[1.1rem] font-semibold leading-none">{t.talla}</span>
            <span className="mt-1 block text-[0.6875rem] tabular-nums text-muted">{t.total}</span>
          </button>
        ))}
      </div>
      {numeros.length > 0 && (
        <div className="mt-3">
          <p className="text-caption text-muted">Shorts, jeans y pantalones:</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {numeros.map((t) => (
              <button
                key={t.talla}
                type="button"
                onClick={() => onElegir(t.talla)}
                aria-label={`Talla ${t.talla}: ${t.total} prendas`}
                className="min-w-11 rounded-full border border-line px-3 py-1.5 text-label tabular-nums"
              >
                {t.talla}
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => onElegir(null)}
        className="cat-etiqueta mt-4 block w-full rounded-full bg-ink px-4 py-3 text-center text-bg"
      >
        Ver toda la ropa ({total}) →
      </button>
     </div>
    </div>
  );
}

/** Un pack: la foto del outfit, qué trae, su precio y el botón para pedirlo completo. */
function TarjetaPack({
  pack,
  simbolo,
  whatsapp,
  grande = false,
}: {
  pack: Pack;
  simbolo: string;
  whatsapp: string | null;
  grande?: boolean;
}) {
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[--radius-card] border border-line bg-bg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={fotoDePack(pack)}
        alt={`${nombreDePack(pack)}: ${pack.prendas}`}
        loading="lazy"
        decoding="async"
        className="aspect-3/4 w-full bg-surface object-cover"
      />
      <div className="flex flex-1 flex-col p-3.5">
        <p className="flex items-baseline justify-between gap-2">
          <span className="cat-etiqueta">
            {nombreDePack(pack)} · {pack.nivel === 'premium' ? 'Premium' : 'Clásico'}
          </span>
          <span className="shrink-0 text-caption text-muted">{pack.para}</span>
        </p>
        <p className={`cat-serif mt-1.5 leading-snug ${grande ? 'text-[1.1rem]' : 'line-clamp-2 text-[0.95rem]'}`}>
          {pack.prendas}
        </p>
        <ul className={`mt-2.5 space-y-1 ${grande ? 'text-label' : 'text-caption'}`}>
          <li>🎁 Tote bag AV Club de regalo</li>
          <li>🚚 Envío gratis{grande ? ' por llevar el pack completo' : ''}</li>
        </ul>
        <p className="mt-auto flex items-baseline justify-between gap-2 pt-3">
          <span className={`font-semibold tabular-nums leading-none ${grande ? 'text-[1.7rem]' : 'text-[1.35rem]'}`}>
            {simbolo}
            {pack.precio}
          </span>
          <span className="cat-etiqueta text-[0.625rem] text-muted">Solo existe 1</span>
        </p>
        {whatsapp && (
          <a
            href={linkPack(whatsapp, pack, simbolo)}
            target="_blank"
            rel="noreferrer"
            onClick={() =>
              eventoPixel('Contact', { content_ids: pack.codigos, content_type: 'product_group', value: pack.precio, currency: 'PEN' })
            }
            className="tap mt-3 flex items-center justify-center gap-2 rounded-full bg-ink text-label font-semibold text-bg"
          >
            <IconoWhatsApp />
            Quiero este pack
          </a>
        )}
      </div>
    </article>
  );
}

/** Barra fina de arriba: los avisos se van turnando solos. */
function Avisos({ avisos }: { avisos: string[] }) {
  const [indice, setIndice] = useState(0);
  useEffect(() => {
    if (avisos.length < 2) return;
    const t = setInterval(() => setIndice((i) => (i + 1) % avisos.length), 3800);
    return () => clearInterval(t);
  }, [avisos.length]);

  if (avisos.length === 0) return null;
  return (
    <div className="border-b border-line bg-surface px-4">
      <p key={indice} className="cat-etiqueta cat-funde py-2.5 text-center" aria-live="off">
        {avisos[indice]}
      </p>
    </div>
  );
}

function Pestana({
  activa,
  onClick,
  children,
}: {
  activa: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={`cat-etiqueta -mb-px shrink-0 whitespace-nowrap border-b-2 py-3.5 transition-colors ${
        activa ? 'border-ink text-ink' : 'border-transparent text-muted'
      }`}
    >
      {children}
    </button>
  );
}

function ChipTalla({
  activa,
  etiqueta,
  onClick,
  children,
}: {
  activa: boolean;
  etiqueta?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      className={`cat-etiqueta min-w-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-center transition-colors ${
        activa ? 'border-ink bg-ink text-bg' : 'border-line bg-bg text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="cat-etiqueta mb-2 text-muted">{titulo}</legend>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </fieldset>
  );
}

function Opcion({
  activa,
  onClick,
  children,
}: {
  activa: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={`min-w-11 rounded-[--radius-control] border px-3 py-2 text-label transition-colors ${
        activa ? 'border-ink bg-ink text-bg' : 'border-line bg-bg'
      }`}
    >
      {children}
    </button>
  );
}

function Corazon({ guardada, onClick, grande = false }: { guardada: boolean; onClick: () => void; grande?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={guardada}
      aria-label={guardada ? 'Quitar de guardadas' : 'Guardar prenda'}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`flex items-center justify-center rounded-full bg-bg/90 shadow-sm backdrop-blur transition-transform active:scale-90 ${
        grande ? 'size-11 text-xl' : 'size-9 text-base'
      } ${guardada ? 'text-[#c0262d]' : 'text-ink'}`}
    >
      {guardada ? '♥' : '♡'}
    </button>
  );
}

export function IconoWhatsApp() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 fill-current">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function Tarjeta({
  prenda: p,
  simbolo,
  guardada,
  onGuardar,
  onVer,
  prioridad = false,
}: {
  prenda: PrendaCatalogo;
  simbolo: string;
  guardada: boolean;
  onGuardar: () => void;
  onVer: () => void;
  prioridad?: boolean;
}) {
  return (
    <article className="group relative">
      <button type="button" onClick={onVer} className="block w-full text-left" aria-label={`Ver ${titulo(p)}`}>
        <div className="relative aspect-3/4 overflow-hidden rounded-[--radius-card] bg-surface">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={p.fotos[0]}
            alt={`${titulo(p)}${p.talla ? `, talla ${p.talla}` : ''}`}
            loading={prioridad ? 'eager' : 'lazy'}
            fetchPriority={prioridad ? 'high' : 'auto'}
            decoding="async"
            className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          {/* En computadora, al pasar el cursor se asoma la segunda foto */}
          {p.fotos[1] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.fotos[1]}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 hidden size-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100 [@media(hover:hover)]:block"
            />
          )}
          {p.nueva && (
            <span className="cat-etiqueta absolute left-2 top-2 bg-ink px-2 py-1 text-[0.625rem] text-bg">Nueva</span>
          )}
        </div>
        <div className="mt-2.5">
          <p className="cat-etiqueta truncate">{titulo(p)}</p>
          <p className="mt-0.5 truncate text-caption text-muted">{subtitulo(p)}</p>
          <p className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-label font-semibold tabular-nums">
              {simbolo}
              {p.precio}
            </span>
            {p.talla && <span className="text-caption text-muted">Talla {p.talla}</span>}
          </p>
        </div>
      </button>
      <span className="absolute right-2 top-2">
        <Corazon guardada={guardada} onClick={onGuardar} />
      </span>
    </article>
  );
}

function Detalle({
  slug,
  prenda: p,
  simbolo,
  whatsapp,
  separa,
  dias,
  guardada,
  onGuardar,
  parecidas,
  onVer,
  onCerrar,
}: {
  slug: string;
  prenda: PrendaCatalogo;
  simbolo: string;
  whatsapp: string | null;
  separa?: number;
  dias?: number | null;
  guardada: boolean;
  onGuardar: () => void;
  parecidas: PrendaCatalogo[];
  onVer: (p: PrendaCatalogo) => void;
  onCerrar: () => void;
}) {
  const [grandes, setGrandes] = useState<string[]>([]);
  const [indice, setIndice] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const carrusel = useRef<HTMLDivElement>(null);

  // La foto grande llega aparte; mientras tanto se ve la mediana (ya en caché).
  useEffect(() => {
    let vigente = true;
    void obtenerFotosGrandes(slug, p.codigo).then((fotos) => {
      if (vigente && fotos.length === p.fotos.length) setGrandes(fotos);
    });
    return () => {
      vigente = false;
    };
  }, [slug, p.codigo, p.fotos.length]);

  // Con la ficha abierta, el fondo no se desplaza; Escape la cierra.
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', tecla);
    return () => {
      document.body.style.overflow = previo;
      window.removeEventListener('keydown', tecla);
    };
  }, [onCerrar]);

  function alDeslizar() {
    const nodo = carrusel.current;
    if (!nodo) return;
    setIndice(Math.round(nodo.scrollLeft / nodo.clientWidth));
  }

  function irA(i: number) {
    const nodo = carrusel.current;
    if (!nodo) return;
    nodo.scrollTo({ left: i * nodo.clientWidth, behavior: 'smooth' });
  }

  async function compartir() {
    const url = window.location.href;
    const texto = `${titulo(p)}${p.talla ? ` · talla ${p.talla}` : ''} · ${simbolo}${p.precio}`;
    try {
      if (navigator.share) await navigator.share({ title: texto, text: texto, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
      }
    } catch {
      /* canceló: no pasa nada */
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titulo(p)}
      className="cat-funde fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
      onClick={onCerrar}
    >
      <div
        className="cat-sube relative flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-y-auto rounded-t-[--radius-sheet] bg-bg sm:max-h-[90dvh] sm:flex-row sm:overflow-hidden sm:rounded-[--radius-card]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar"
          className="absolute right-3 top-3 z-10 flex size-10 items-center justify-center rounded-full bg-bg/90 text-lg shadow-sm backdrop-blur"
        >
          ✕
        </button>

        {/* Fotos: se deslizan de lado */}
        <div className="relative shrink-0 bg-surface sm:w-[54%]">
          <div
            ref={carrusel}
            onScroll={alDeslizar}
            className="sin-barra flex snap-x snap-mandatory overflow-x-auto"
          >
            {p.fotos.map((mediana, i) => (
              <div
                key={mediana}
                className="aspect-3/4 w-full shrink-0 snap-center bg-contain bg-center bg-no-repeat sm:aspect-auto sm:h-[90dvh]"
                style={{ backgroundImage: `url("${mediana}")` }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={grandes[i] ?? mediana}
                  alt={`Foto ${i + 1} de ${titulo(p)}`}
                  decoding="async"
                  className="size-full object-contain"
                />
              </div>
            ))}
          </div>
          {p.fotos.length > 1 && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
              {p.fotos.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Foto ${i + 1}`}
                  aria-current={i === indice}
                  onClick={() => irA(i)}
                  className={`h-1.5 rounded-full transition-all ${i === indice ? 'w-6 bg-ink' : 'w-1.5 bg-ink/30'}`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-5 p-5 pb-safe sm:overflow-y-auto sm:p-8">
          <div>
            <p className="cat-etiqueta text-muted">
              {tipoDe(p) ?? 'Prenda'} · Pieza única
            </p>
            <h2 className="cat-serif mt-1.5 text-3xl leading-tight">{titulo(p)}</h2>
            {p.nombre && p.nombre !== titulo(p) && <p className="mt-1 text-label text-muted">{p.nombre}</p>}
            <p className="mt-3 flex items-baseline gap-3">
              <span className="text-[1.75rem] font-semibold tabular-nums">
                {simbolo}
                {p.precio}
              </span>
              {p.talla && (
                <span className="rounded-[--radius-control] border border-ink px-2.5 py-1 text-label font-medium">
                  Talla {p.talla}
                </span>
              )}
            </p>
          </div>

          {whatsapp && (
            <a
              href={linkLaQuiero(whatsapp, p, simbolo)}
              target="_blank"
              rel="noreferrer"
              onClick={() => eventoPixel('Contact', { content_ids: [p.codigo], value: p.precio, currency: 'PEN' })}
              className="tap flex items-center justify-center gap-2.5 rounded-full bg-[#1fa855] px-5 py-4 text-body font-semibold text-white shadow-[0_10px_24px_-10px_rgb(31_168_85/0.7)] transition-transform active:scale-[0.98]"
            >
              <IconoWhatsApp />
              La quiero · pedir por WhatsApp
            </a>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onGuardar}
              aria-pressed={guardada}
              className={`cat-etiqueta flex-1 rounded-full border py-3 transition-colors ${
                guardada ? 'border-ink bg-ink text-bg' : 'border-line'
              }`}
            >
              {guardada ? '♥ Guardada' : '♡ Guardar'}
            </button>
            <button type="button" onClick={() => void compartir()} className="cat-etiqueta flex-1 rounded-full border border-line py-3">
              {copiado ? 'Link copiado' : 'Compartir'}
            </button>
          </div>

          <ul className="space-y-2 border-t border-line pt-4 text-label text-muted">
            <li>✓ Solo hay una: es original y no se repite.</li>
            {separa ? (
              <li>
                ✓ Sepárala con {simbolo}
                {separa}
                {dias ? ` y completa el pago en ${dias} días.` : '.'}
              </li>
            ) : null}
            <li>✓ Envíos a todo el Perú.</li>
            <li className="text-caption">Código {p.codigo}</li>
          </ul>

          {parecidas.length > 0 && (
            <div className="border-t border-line pt-4">
              <p className="cat-etiqueta text-muted">También te puede gustar</p>
              <ul className="sin-barra -mx-5 mt-3 flex gap-2.5 overflow-x-auto px-5 sm:-mx-8 sm:px-8">
                {parecidas.map((otra) => (
                  <li key={otra.codigo} className="w-24 shrink-0">
                    <button type="button" onClick={() => onVer(otra)} className="block w-full text-left">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={otra.fotos[0]}
                        alt={titulo(otra)}
                        loading="lazy"
                        decoding="async"
                        className="aspect-3/4 w-full rounded-[--radius-card] bg-surface object-cover"
                      />
                      <span className="mt-1 block truncate text-caption">
                        {simbolo}
                        {otra.precio}
                        {otra.talla ? ` · ${otra.talla}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button type="button" onClick={onCerrar} className="cat-etiqueta py-2 text-muted sm:hidden">
            Seguir viendo
          </button>
        </div>
      </div>
    </div>
  );
}
