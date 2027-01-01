// Los diseños de historia de American Vintage Club (aprobados por el
// dueño el 01/01), más «cómo comprar» y «grupo VIP» en el mismo estilo. Se dibujan en el celular con las fotos reales: nada de IA.
// Todo lo importante queda entre y=250 y y=1670, donde Instagram no lo tapa.

export interface FotoPrenda {
  clase: 'modelo' | 'sola' | 'detalle';
  url: string;
  mediana: string | null;
  /** Centro de la prenda en la foto, de 0 a 1000. */
  x: number;
  y: number;
}

export interface PrendaHistoria {
  code: string;
  nombre?: string;
  marca: string | null;
  talla: string | null;
  precio: number;
  fotos?: FotoPrenda[];
}

export type Diseno = 'portada' | 'ficha' | 'diptico' | 'detalle' | 'seleccion' | 'vendidas' | 'comprar' | 'grupo';

const W = 1080;
const H = 1920;
const M = 64;
const TIENDA = 'American Vintage Club';
const TINTA = '#111111';
const BLANCO = '#FFFFFF';
const FUENTE = '"Helvetica Neue", Helvetica, Arial, sans-serif';

type Ctx = CanvasRenderingContext2D;
type FotoLista = { img: HTMLImageElement; x: number; y: number } | null;

export function cargarImagen(urls: (string | null | undefined)[]): Promise<HTMLImageElement | null> {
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

/** La foto de esa clase; si no hay, la que más se le parezca. */
async function traer(p: PrendaHistoria, ...clases: FotoPrenda['clase'][]): Promise<FotoLista> {
  const f = clases.map((c) => p.fotos?.find((x) => x.clase === c)).find(Boolean) ?? p.fotos?.[0];
  const img = f ? await cargarImagen([f.url, f.mediana]) : null;
  return img && f ? { img, x: f.x, y: f.y } : null;
}

/** Cubre el recuadro sin deformar y deja la prenda a la altura `alto` (0 arriba, 1 abajo) del recorte. */
function cubrir(ctx: Ctx, f: FotoLista, x: number, y: number, w: number, h: number, alto = 0.5) {
  if (!f) {
    ctx.fillStyle = '#D9D9D9';
    ctx.fillRect(x, y, w, h);
    return;
  }
  const { img } = f;
  const escala = Math.max(w / img.width, h / img.height);
  const sw = w / escala;
  const sh = h / escala;
  const sx = Math.max(0, Math.min(img.width - sw, (f.x / 1000) * img.width - sw / 2));
  const sy = Math.max(0, Math.min(img.height - sh, (f.y / 1000) * img.height - sh * alto));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

interface Estilo {
  t: number;
  color?: string;
  peso?: 400 | 700;
  /** Espacio entre letras, en px. */
  espacio?: number;
  derecha?: boolean;
  /** Ancho máximo: achica la letra hasta que entre. */
  ancho?: number;
}

function poner(ctx: Ctx, e: Estilo, t: number) {
  ctx.font = `${e.peso ?? 400} ${t}px ${FUENTE}`;
  // Los Safari antiguos no tienen letterSpacing: sale un poco más abierto y ya.
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${((e.espacio ?? 0) * t) / e.t}px`;
}

/** Una línea; `y` es la línea base. Devuelve el tamaño con el que entró. */
function texto(ctx: Ctx, s: string, x: number, y: number, e: Estilo) {
  let t = e.t;
  poner(ctx, e, t);
  const ancho = ctx.measureText(s).width;
  if (e.ancho && ancho > e.ancho) {
    t = Math.max(20, Math.floor((t * e.ancho) / ancho));
    poner(ctx, e, t);
  }
  ctx.fillStyle = e.color ?? TINTA;
  ctx.textAlign = e.derecha ? 'right' : 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
  return t;
}

const tienda = (ctx: Ctx, x: number, y: number, color: string) => texto(ctx, TIENDA, x, y, { t: 27, peso: 700, color });

/** Logos en public/logos. `color`: los escudos que en blanco se vuelven una mancha. */
const LOGOS: { marca: RegExp; archivo: string; color?: boolean }[] = [
  { marca: /\bnfl\b/i, archivo: 'nfl', color: true },
  { marca: /\bnba\b/i, archivo: 'nba', color: true },
  { marca: /\bmlb\b/i, archivo: 'mlb', color: true },
  { marca: /harley/i, archivo: 'harley-davidson', color: true },
  { marca: /tommy hilfiger|^tommy$|tommy jeans/i, archivo: 'tommy-hilfiger', color: true },
  { marca: /jordan/i, archivo: 'jordan' },
  { marca: /nike/i, archivo: 'nike' },
  { marca: /adidas/i, archivo: 'adidas' },
  { marca: /under ?armou?r/i, archivo: 'under-armour' },
  { marca: /champion/i, archivo: 'champion' },
  { marca: /puma/i, archivo: 'puma' },
  { marca: /\bfila\b/i, archivo: 'fila' },
  { marca: /reebok/i, archivo: 'reebok' },
  { marca: /asics/i, archivo: 'asics' },
  { marca: /lacoste/i, archivo: 'lacoste' },
  { marca: /ralph lauren/i, archivo: 'ralph-lauren' },
  { marca: /calvin klein/i, archivo: 'calvin-klein' },
  { marca: /columbia/i, archivo: 'columbia' },
  { marca: /north face/i, archivo: 'the-north-face' },
  { marca: /carhartt/i, archivo: 'carhartt' },
];

/** Logo de la marca, pequeño y en blanco, pegado a la derecha en `x` y centrado en `y`. Sin logo guardado, nada. */
async function logo(ctx: Ctx, p: PrendaHistoria, x: number, y: number, ancho = 150, alto = 62) {
  const l = LOGOS.find((o) => o.marca.test(p.marca ?? ''));
  const img = l ? await cargarImagen([`/logos/${l.archivo}.svg`]) : null;
  if (!l || !img?.width || !img.height) return;
  const escala = Math.min(ancho / img.width, alto / img.height);
  const w = Math.round(img.width * escala);
  const h = Math.round(img.height * escala);
  const lienzo = document.createElement('canvas');
  lienzo.width = w;
  lienzo.height = h;
  const c = lienzo.getContext('2d')!;
  c.drawImage(img, 0, 0, w, h);
  if (!l.color) {
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = BLANCO;
    c.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.drawImage(lienzo, x - w, y - h / 2);
  ctx.restore();
}

function velo(ctx: Ctx, desde: number, hasta: number, arriba: number, abajo: number) {
  const g = ctx.createLinearGradient(0, desde, 0, hasta);
  g.addColorStop(0, `rgba(0,0,0,${arriba})`);
  g.addColorStop(1, `rgba(0,0,0,${abajo})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, Math.min(desde, hasta), W, Math.abs(hasta - desde));
}

const numero = (p: PrendaHistoria) => String(Number(p.code.replace(/\D/g, '')));
const nombre = (p: PrendaHistoria) => p.nombre ?? 'Prenda';
const titulo = (p: PrendaHistoria) => p.marca ?? nombre(p);
const tallaYPrecio = (p: PrendaHistoria) => [p.talla ? `Talla ${p.talla}` : null, `S/ ${p.precio}`].filter(Boolean).join('   ');
const responde = (p: PrendaHistoria) => `Responde «${numero(p)}»`;

/** «Harley Davidson» en dos líneas parejas; una sola palabra queda en una. */
function enDosLineas(s: string) {
  const palabras = s.split(' ');
  if (palabras.length < 2) return [s];
  let mejor = [s];
  let largo = Infinity;
  for (let n = 1; n < palabras.length; n++) {
    const par = [palabras.slice(0, n).join(' '), palabras.slice(n).join(' ')];
    const l = Math.max(par[0]!.length, par[1]!.length);
    if (l < largo) [mejor, largo] = [par, l];
  }
  return mejor;
}

async function portada(ctx: Ctx, p: PrendaHistoria) {
  const puesta = await traer(p, 'modelo');
  const sola = p.fotos?.some((f) => f.clase === 'sola') ? await traer(p, 'sola') : null;
  cubrir(ctx, puesta, 0, 0, W, H, 0.5);
  velo(ctx, 0, 350, 0.3, 0);
  velo(ctx, 860, 1540, 0, 0.55);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 1540, W, H - 1540);
  tienda(ctx, M, 276, BLANCO);
  await logo(ctx, p, W - M, 267);
  // El texto va al costado contrario de la prenda.
  const derecha = Boolean(puesta && puesta.x < 400);
  const x = derecha ? W - M : M;
  if (sola) cubrir(ctx, sola, derecha ? W - M - 250 : M, 1040, 250, 310);
  texto(ctx, titulo(p), x - (derecha ? 0 : 5), 1470, { t: 124, peso: 700, espacio: -4, color: BLANCO, derecha, ancho: 600 });
  texto(ctx, nombre(p), x, 1536, { t: 38, color: BLANCO, derecha });
  texto(ctx, tallaYPrecio(p), x, 1586, { t: 38, color: BLANCO, derecha });
  texto(ctx, responde(p), x, 1650, { t: 34, color: 'rgba(255,255,255,0.8)', derecha });
}

async function ficha(ctx: Ctx, p: PrendaHistoria) {
  const [puesta, sola] = await Promise.all([traer(p, 'modelo'), traer(p, 'sola', 'detalle')]);
  cubrir(ctx, puesta, 0, 0, W, 1180, 0.62);
  velo(ctx, 0, 350, 0.3, 0);
  tienda(ctx, M, 276, BLANCO);
  await logo(ctx, p, W - M, 267);
  cubrir(ctx, sola, M, 1244, 440, 440);
  const x = 552;
  const fin = W - M;
  texto(ctx, titulo(p), x - 5, 1332, { t: 116, peso: 700, espacio: -3, ancho: fin - x + 5 });
  texto(ctx, nombre(p), x, 1404, { t: 38, ancho: fin - x });
  ctx.fillStyle = TINTA;
  ctx.fillRect(x, 1444, fin - x, 2);
  const filas = [...(p.talla ? [['Talla', p.talla]] : []), ['Precio', `S/ ${p.precio}`]] as [string, string][];
  filas.forEach(([a, b], n) => {
    texto(ctx, a, x, 1502 + n * 60, { t: 38 });
    texto(ctx, b, fin, 1502 + n * 60, { t: 38, peso: 700, derecha: true, ancho: 260 });
  });
  texto(ctx, responde(p), x, 1670, { t: 34, color: '#555555' });
}

async function diptico(ctx: Ctx, p: PrendaHistoria) {
  const [puesta, sola] = await Promise.all([traer(p, 'modelo'), traer(p, 'sola', 'detalle')]);
  cubrir(ctx, puesta, 0, 0, W, 860, 0.6);
  cubrir(ctx, sola, 0, 1080, W, 840);
  ctx.fillStyle = BLANCO;
  ctx.fillRect(0, 860, W, 220);
  const t = texto(ctx, titulo(p), M - 6, 1022, { t: 150, peso: 700, espacio: -6, ancho: 540 });
  if (t < 90) {
    // Nombre largo: se ve mejor en dos líneas.
    ctx.fillStyle = BLANCO;
    ctx.fillRect(0, 860, 620, 220);
    enDosLineas(titulo(p)).forEach((l, n, a) =>
      texto(ctx, l, M - 3, a.length > 1 ? 956 + n * 84 : 1000, { t: 86, peso: 700, espacio: -3, ancho: 540 }),
    );
  }
  [nombre(p), tallaYPrecio(p), responde(p)].forEach((l, n) =>
    texto(ctx, l, W - M, 930 + n * 50, { t: 38, derecha: true, ancho: 400 }),
  );
  tienda(ctx, M, 1138, BLANCO);
  await logo(ctx, p, W - M, 1136);
}

/** Regla del dueño: la foto con modelo siempre va grande y el recuadro chico es la prenda. */
async function detalle(ctx: Ctx, p: PrendaHistoria) {
  const [puesta, sola] = await Promise.all([traer(p, 'modelo'), traer(p, 'sola', 'detalle')]);
  cubrir(ctx, puesta, 0, 0, W, 1330, 0.52);
  velo(ctx, 0, 400, 0.35, 0);
  tienda(ctx, M, 276, BLANCO);
  await logo(ctx, p, W - M, 267);
  ctx.fillStyle = TINTA;
  ctx.fillRect(0, 1330, W, H - 1330);
  cubrir(ctx, sola, M, 1210, 400, 480);
  const x = 508;
  const lineas = enDosLineas(titulo(p));
  const base = lineas.length > 1 ? 1452 : 1530;
  lineas.forEach((l, n) => texto(ctx, l, x - 4, base + n * 96, { t: 100, peso: 700, espacio: -3, color: BLANCO, ancho: W - M - x }));
  texto(ctx, nombre(p), x, 1604, { t: 36, color: BLANCO, ancho: W - M - x });
  texto(ctx, tallaYPrecio(p), x, 1648, { t: 36, color: BLANCO });
  texto(ctx, responde(p), x, 1692, { t: 32, color: '#BBBBBB' });
}

async function seleccion(ctx: Ctx, prendas: PrendaHistoria[], grupo: string) {
  const cuatro = prendas.slice(0, 4);
  const fotos = await Promise.all(cuatro.map((p) => traer(p, 'sola')));
  tienda(ctx, M, 276, TINTA);
  texto(ctx, grupo, M - 8, 452, { t: 182, peso: 700, espacio: -9, ancho: W - M * 2 });
  cuatro.forEach((p, n) => {
    const x = M + (n % 2) * 496;
    const y = 506 + Math.floor(n / 2) * 570;
    cubrir(ctx, fotos[n]!, x, y, 456, 440);
    texto(ctx, titulo(p), x, y + 490, { t: 36, peso: 700, ancho: 320 });
    texto(ctx, `S/ ${p.precio}`, x + 456, y + 490, { t: 36, derecha: true });
    if (p.talla) texto(ctx, `Talla ${p.talla}`, x, y + 532, { t: 32, color: '#555555', ancho: 260 });
    texto(ctx, `n.º ${numero(p)}`, x + 456, y + 532, { t: 32, color: '#555555', derecha: true });
  });
  for (const [n, p] of cuatro.entries()) await logo(ctx, p, M + (n % 2) * 496 + 436, 506 + Math.floor(n / 2) * 570 + 38, 92, 40);
  texto(ctx, 'Responde con el número del que te guste', M, 1696, { t: 36 });
}

/** Sticker rojo «AGOTADO», un poco inclinado, centrado en el punto dado. */
function sticker(ctx: Ctx, x: number, y: number, ancho: number) {
  const t = ancho * 0.165;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.12);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#D3121B';
  ctx.fillRect(-ancho / 2, -t * 0.82, ancho, t * 1.64);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = BLANCO;
  ctx.lineWidth = Math.max(3, ancho * 0.01);
  const b = ancho * 0.025;
  ctx.strokeRect(-ancho / 2 + b, -t * 0.82 + b, ancho - b * 2, t * 1.64 - b * 2);
  poner(ctx, { t, peso: 700, espacio: t * 0.04 }, t);
  ctx.fillStyle = BLANCO;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('AGOTADO', 0, t * 0.36);
  ctx.restore();
}

async function vendidas(ctx: Ctx, prendas: PrendaHistoria[], frase: string) {
  const lista = prendas.slice(0, 4);
  ctx.fillStyle = TINTA;
  ctx.fillRect(0, 0, W, H);
  const puestas = await Promise.all(lista.map((p) => traer(p, 'modelo')));
  if (lista.length === 4) {
    puestas.forEach((f, n) => cubrir(ctx, f, (n % 2) * 540, Math.floor(n / 2) * 625, 540, 625, 0.58));
  } else {
    const solas = await Promise.all(lista.map((p) => traer(p, 'sola', 'detalle')));
    const ancho = W / lista.length;
    lista.forEach((_, n) => {
      cubrir(ctx, puestas[n]!, n * ancho, 0, ancho, 830, 0.58);
      cubrir(ctx, solas[n]!, n * ancho, 830, ancho, 420);
    });
  }
  const columnas = lista.length === 4 ? 2 : lista.length;
  // Entre la foto puesta y la foto sola: se lee sin tapar la cara.
  lista.forEach((_, n) =>
    sticker(
      ctx,
      ((n % columnas) + 0.5) * (W / columnas),
      lista.length === 4 ? Math.floor(n / 2) * 625 + 470 : 830,
      Math.min(560, (W / columnas) * 0.78),
    ),
  );
  tienda(ctx, M, 1322, BLANCO);
  texto(ctx, lista.length > 1 ? frase : 'Agotado', M - 6, 1448, { t: 128, peso: 700, espacio: -5, color: BLANCO, ancho: W - M * 2 });
  lista.forEach((p, n) =>
    texto(ctx, [p.marca, `${nombre(p)[0]!.toLowerCase()}${nombre(p).slice(1)}`].filter(Boolean).join(', ') + (p.talla ? ` talla ${p.talla}` : ''), M, 1520 + n * 44, {
      t: 36,
      color: BLANCO,
      ancho: W - M * 2,
    }),
  );
  texto(ctx, 'Lo nuevo sale primero en el grupo VIP. Link en el perfil.', M, 1540 + lista.length * 44, { t: 34, color: '#BBBBBB' });
}

const PASOS = [
  ['Mándanos la captura', 'de la prenda que te gustó'],
  ['Sepárala con S/ 10', 'y queda reservada para ti'],
  ['Completa el pago', 'tienes hasta 5 días'],
  ['Recíbela por Shalom', 'enviamos a todo el Perú'],
] as const;

/** Parte la frase en líneas que entren en `ancho`. */
function lineasDe(ctx: Ctx, s: string, e: Estilo, ancho: number) {
  poner(ctx, e, e.t);
  const lineas: string[] = [];
  for (const palabra of s.split(' ')) {
    const junta = lineas.length ? `${lineas.at(-1)} ${palabra}` : palabra;
    if (lineas.length && ctx.measureText(junta).width <= ancho) lineas[lineas.length - 1] = junta;
    else lineas.push(palabra);
  }
  return lineas;
}

/** Cómo comprar: 0 en blanco, 1 en negro, 2 con una foto arriba. */
async function comprar(ctx: Ctx, p: PrendaHistoria | undefined, frase: string, version: number) {
  const conFoto = version === 2 && p ? await traer(p, 'modelo') : null;
  const negro = version === 1;
  const color = negro ? BLANCO : TINTA;
  const gris = negro ? '#BBBBBB' : '#555555';
  ctx.fillStyle = negro ? TINTA : BLANCO;
  ctx.fillRect(0, 0, W, H);
  let y = 742;
  let alto = 210;
  if (conFoto) {
    cubrir(ctx, conFoto, 0, 0, W, 770, 0.6);
    velo(ctx, 0, 350, 0.3, 0);
    tienda(ctx, M, 276, BLANCO);
    texto(ctx, frase, M - 4, 892, { t: 100, peso: 700, espacio: -4, ancho: W - M * 2 });
    y = 940;
    alto = 162;
  } else {
    tienda(ctx, M, 276, color);
    const e: Estilo = { t: 168, peso: 700, espacio: -8, color };
    lineasDe(ctx, frase, e, W - M * 2).forEach((l, n) => texto(ctx, l, M - 8, 460 + n * 160, { ...e, ancho: W - M * 2 }));
  }
  const t = conFoto ? 46 : 56;
  PASOS.forEach(([a, b], n) => {
    const arriba = y + n * alto;
    ctx.fillStyle = color;
    ctx.fillRect(M, arriba, W - M * 2, 2);
    texto(ctx, String(n + 1), M - 2, arriba + alto / 2 + t * 0.8, { t: t * 2.1, peso: 700, espacio: -4, color });
    texto(ctx, a, 220, arriba + alto / 2 - 2, { t, peso: 700, espacio: -1, color });
    texto(ctx, b, 220, arriba + alto / 2 + t * 0.95, { t: t * 0.72, color: gris });
  });
  const fin = y + 4 * alto;
  ctx.fillStyle = color;
  ctx.fillRect(M, fin, W - M * 2, 2);
  texto(ctx, 'WhatsApp 977 815 875', M, fin + 66, { t: 40, peso: 700, color });
  texto(ctx, 'Link en la bio', W - M, fin + 66, { t: 36, color: gris, derecha: true });
}

/** Grupo VIP: 0 foto completa, 1 foto arriba y texto en blanco. */
async function grupo(ctx: Ctx, p: PrendaHistoria, frase: string, version: number) {
  const foto = await traer(p, 'modelo');
  const entera = version === 0;
  cubrir(ctx, foto, 0, 0, W, entera ? H : 1090, entera ? 0.42 : 0.6);
  velo(ctx, 0, 350, 0.3, 0);
  tienda(ctx, M, 276, BLANCO);
  if (entera) {
    velo(ctx, 760, 1400, 0, 0.62);
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(0, 1400, W, H - 1400);
  }
  const color = entera ? BLANCO : TINTA;
  const e: Estilo = { t: 138, peso: 700, espacio: -6, color };
  const lineas = lineasDe(ctx, frase, e, W - M * 2);
  lineas.forEach((l, n) => texto(ctx, l, M - 7, 1490 - (lineas.length - 1 - n) * 132, { ...e, ancho: W - M * 2 }));
  ctx.fillStyle = color;
  ctx.fillRect(M, 1550, W - M * 2, 112);
  texto(ctx, 'Entrar es gratis', M + 32, 1620, { t: 40, peso: 700, color: entera ? TINTA : BLANCO });
  texto(ctx, 'Toca el link de nuestra bio', W - M - 32, 1620, { t: 36, color: entera ? TINTA : BLANCO, derecha: true });
}

/** Dibuja la historia completa (1080 × 1920) y la devuelve como JPG. */
export async function dibujarHistoria(diseno: Diseno, prendas: PrendaHistoria[], frase: string, version = 0): Promise<string> {
  const lienzo = document.createElement('canvas');
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = BLANCO;
  ctx.fillRect(0, 0, W, H);
  const p = prendas[0];
  if (diseno === 'seleccion') await seleccion(ctx, prendas, frase);
  else if (diseno === 'vendidas') await vendidas(ctx, prendas, frase);
  else if (diseno === 'comprar') await comprar(ctx, p, frase, version);
  else if (p && diseno === 'grupo') await grupo(ctx, p, frase, version);
  else if (p && diseno !== 'grupo') await { portada, ficha, diptico, detalle }[diseno](ctx, p);
  return lienzo.toDataURL('image/jpeg', 0.92);
}
