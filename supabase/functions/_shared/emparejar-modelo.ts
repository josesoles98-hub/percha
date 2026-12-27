// Escoger a la persona que combina con la prenda (26/12/2026).
//
// El dueño: «si ves que es ropa de baño, busca a alguien que esté por la
// playa». Dos pasos: cada foto del banco se ficha una sola vez, y para cada
// prenda se escoge mirando su foto contra esas fichas. Si ninguna combina, no
// se gasta en generar: se le dice qué foto falta subir.

import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const anthropic = new Anthropic();
const MODELO_FICHA = 'claude-haiku-5-5';
const MODELO_PAREJA = 'claude-opus-5-6';
const FOTOS_POR_CONSULTA = 8;
const FOTOS_POR_CORRIDA = 48;

export interface Ficha {
  lugar: string;
  clima: string;
  postura: string;
  piernas_visibles: boolean;
  torso_visible: boolean;
  cabeza_visible: boolean;
  de_espaldas: boolean;
  adulto: boolean;
  ropa: string;
  escena: string;
}

const ESQUEMA_FICHA = {
  type: 'object',
  additionalProperties: false,
  required: ['fotos'],
  properties: {
    fotos: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'numero', 'lugar', 'clima', 'postura', 'piernas_visibles', 'torso_visible',
          'cabeza_visible', 'de_espaldas', 'adulto', 'ropa', 'escena',
        ],
        properties: {
          numero: { type: 'integer' },
          lugar: {
            type: 'string',
            enum: [
              'playa', 'piscina', 'barco', 'pueblo_o_mirador_de_costa', 'calle', 'cafe_o_restaurante',
              'casa', 'gimnasio', 'bosque_o_campo', 'montana_o_nieve', 'oficina_u_hotel', 'auto', 'fondo_liso', 'otro',
            ],
          },
          clima: { type: 'string', enum: ['calor', 'templado', 'frio'], description: 'Según la luz, el lugar y la ropa.' },
          postura: { type: 'string', enum: ['parado', 'caminando', 'sentado', 'otra'] },
          piernas_visibles: {
            type: 'boolean',
            description: 'true solo si se ven las dos piernas desde la cadera hasta más abajo de las rodillas, sin mesa ni objetos que las tapen.',
          },
          torso_visible: { type: 'boolean', description: 'true si se ve el pecho completo, sin brazos u objetos que lo tapen.' },
          cabeza_visible: { type: 'boolean' },
          de_espaldas: { type: 'boolean' },
          adulto: { type: 'boolean', description: 'false si la persona parece menor de 18 años o si hay duda.' },
          ropa: { type: 'string', description: 'Qué lleva puesto arriba, abajo y en los pies, máximo 15 palabras.' },
          escena: { type: 'string', description: 'El lugar y el ambiente, máximo 15 palabras.' },
        },
      },
    },
  },
} as const;

const ESQUEMA_PAREJA = {
  type: 'object',
  additionalProperties: false,
  required: ['prenda', 'reveladora', 'numero', 'motivo', 'falta'],
  properties: {
    prenda: { type: 'string', description: 'Qué es la prenda y para qué ocasión, máximo 12 palabras.' },
    reveladora: { type: 'boolean', description: 'true si es bikini, traje de baño de mujer, lencería o ropa interior.' },
    numero: { type: 'integer', description: 'Número de la persona escogida, o 0 si ninguna combina.' },
    motivo: { type: 'string', description: 'Por qué combina, máximo 15 palabras.' },
    falta: { type: 'string', description: 'Si numero es 0: qué foto debería subir el dueño, máximo 10 palabras. Si no, vacío.' },
  },
} as const;

async function consultar<T>(
  modelo: string,
  contenido: Anthropic.ContentBlockParam[],
  esquema: Record<string, unknown>,
  tope: number,
): Promise<T> {
  const r = await anthropic.messages.create({
    model: modelo,
    max_tokens: tope,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: esquema } },
    messages: [{ role: 'user', content: contenido }],
  });
  const bloque = r.content.find((b) => b.type === 'text');
  if (r.stop_reason !== 'end_turn' || bloque?.type !== 'text') throw new Error(`Claude no respondió (${r.stop_reason})`);
  return JSON.parse(bloque.text) as T;
}

async function firmarChicas(admin: SupabaseClient, rutas: string[], ancho: number): Promise<Array<string | null>> {
  return await Promise.all(
    rutas.map((ruta) =>
      admin.storage
        .from('item-photos')
        .createSignedUrl(ruta, 600, { transform: { width: ancho, height: ancho * 2, resize: 'contain', quality: 75 } })
        .then((r) => r.data?.signedUrl ?? null)
    ),
  );
}

async function rutasDelBanco(admin: SupabaseClient, storeId: string, genero: 'dama' | 'varon'): Promise<string[]> {
  const carpeta = `${storeId}/_modelos/${genero}`;
  const { data, error } = await admin.storage.from('item-photos').list(carpeta, { limit: 1000 });
  if (error) throw error;
  return (data ?? []).filter((f) => f.id).map((f) => `${carpeta}/${f.name}`);
}

async function leerFichas(admin: SupabaseClient, storeId: string): Promise<Map<string, Ficha>> {
  const { data, error } = await admin.from('modelos_ficha').select('path, ficha').eq('store_id', storeId).limit(5000);
  if (error) throw error;
  return new Map((data ?? []).map((f) => [f.path as string, f.ficha as Ficha]));
}

/** Mira las fotos del banco que todavía no tienen ficha. Devuelve cuántas quedan. */
export async function ficharNuevas(admin: SupabaseClient, storeId: string, generos: Array<'dama' | 'varon'>): Promise<number> {
  const [listas, fichas] = await Promise.all([
    Promise.all(generos.map((g) => rutasDelBanco(admin, storeId, g))),
    leerFichas(admin, storeId),
  ]);
  const faltan = listas.flat().filter((r) => !fichas.has(r));
  const ahora = faltan.slice(0, FOTOS_POR_CORRIDA);
  const lotes: string[][] = [];
  for (let i = 0; i < ahora.length; i += FOTOS_POR_CONSULTA) lotes.push(ahora.slice(i, i + FOTOS_POR_CONSULTA));

  const hechas = await Promise.allSettled(
    lotes.map(async (lote) => {
      const urls = await firmarChicas(admin, lote, 512);
      const contenido: Anthropic.ContentBlockParam[] = [];
      urls.forEach((url, i) => {
        if (!url) return;
        contenido.push({ type: 'text', text: `Foto ${i + 1}:` }, { type: 'image', source: { type: 'url', url } });
      });
      contenido.push({
        type: 'text',
        text: 'Son fotos de personas que se usan como modelos en una tienda de ropa. Llena la ficha de cada una con lo que se ve; no adivines lo que queda fuera de la foto.',
      });
      const { fotos } = await consultar<{ fotos: Array<Ficha & { numero: number }> }>(MODELO_FICHA, contenido, ESQUEMA_FICHA, 8000);
      const filas = fotos
        .filter((f) => urls[f.numero - 1])
        .map(({ numero, ...ficha }) => ({ path: lote[numero - 1], store_id: storeId, ficha }));
      const { error } = await admin.from('modelos_ficha').upsert(filas);
      if (error) throw error;
      return filas.length;
    }),
  );
  for (const h of hechas) if (h.status === 'rejected') console.error('ficharNuevas', String(h.reason).slice(0, 300));
  return faltan.length - hechas.reduce((n, h) => n + (h.status === 'fulfilled' ? h.value : 0), 0);
}

const COSTA = ['playa', 'piscina', 'barco', 'pueblo_o_mirador_de_costa'];
const NATURALEZA = ['montana_o_nieve', 'bosque_o_campo'];
const MINIMO_POR_LUGAR = 5;
const MAXIMO_OPCIONES = 90;

/**
 * Dónde quiere el dueño cada tipo de prenda (26/12): las camisas en playa,
 * Santorini o Ibiza; las casacas en el campo o la nieve. Las de franela o
 * abrigadas también pueden ir al campo.
 */
function lugaresPara(tipo: string, descripcion: string): string[] | null {
  const t = tipo.toLowerCase();
  const d = descripcion.toLowerCase();
  if (/camisa/.test(t)) return /franela|flannel|leñador|gruesa|pana|corduroy/.test(d) ? [...NATURALEZA, ...COSTA] : COSTA;
  if (/casaca/.test(t)) return NATURALEZA;
  if (/short|bermuda/.test(t) && /baño|playa|surf|boardshort|tropical|hawai/.test(d)) return COSTA;
  return null;
}

export type Eleccion = { persona: string; motivo: string } | { persona: null; falta: string };

export async function escogerPersona(
  admin: SupabaseClient,
  p: {
    storeId: string;
    genero: 'dama' | 'varon';
    categoria: 'upper_body' | 'lower_body' | 'dresses' | 'accessory';
    tipo: string;
    descripcion: string;
    nota: string;
    fotoPrenda: string;
    evitar: Set<string>;
  },
): Promise<Eleccion> {
  const quien = p.genero === 'dama' ? 'mujer' : 'hombre';
  const [rutas, fichas, usos, [foto]] = await Promise.all([
    rutasDelBanco(admin, p.storeId, p.genero),
    leerFichas(admin, p.storeId),
    admin.from('fotos_modelo_cola').select('modelo_path').eq('store_id', p.storeId).not('modelo_path', 'is', null),
    firmarChicas(admin, [p.fotoPrenda], 768),
  ]);
  if (rutas.length === 0) return { persona: null, falta: `Faltan fotos de modelos de ${quien}` };
  if (!foto) throw new Error('No pude leer la foto de la prenda');

  // Lo que no depende de gustos se decide aquí, no lo opina la IA.
  const sirven = rutas.filter((r) => {
    const f = fichas.get(r);
    if (!f || !f.adulto || f.de_espaldas || !f.cabeza_visible) return false;
    if (p.categoria === 'lower_body') return f.piernas_visibles;
    if (p.categoria === 'dresses') return f.piernas_visibles && f.torso_visible;
    return p.categoria === 'accessory' || f.torso_visible;
  });
  const libres = sirven.filter((r) => !p.evitar.has(r));
  if (libres.length === 0) {
    return {
      persona: null,
      falta: p.categoria === 'upper_body' || p.categoria === 'accessory'
        ? `Sube más fotos de ${quien}, de frente`
        : `Sube más fotos de ${quien} de cuerpo entero`,
    };
  }
  const cuenta = new Map<string, number>();
  for (const u of usos.data ?? []) cuenta.set(u.modelo_path as string, (cuenta.get(u.modelo_path as string) ?? 0) + 1);

  // Primero los lugares que pidió el dueño; si hay muy pocas, entran todas.
  // Las menos usadas van antes, y no se mandan más de 90 para no gastar de más.
  const lugares = lugaresPara(p.tipo, p.descripcion);
  const enSuLugar = lugares ? libres.filter((r) => lugares.includes(fichas.get(r)!.lugar)) : libres;
  const opciones = (enSuLugar.length >= MINIMO_POR_LUGAR ? enSuLugar : libres)
    .map((ruta) => ({ ruta, usos: cuenta.get(ruta) ?? 0, azar: Math.random() }))
    .sort((a, b) => a.usos - b.usos || a.azar - b.azar)
    .slice(0, MAXIMO_OPCIONES)
    .map((o) => o.ruta);

  const lista = opciones
    .map((r, i) => {
      const f = fichas.get(r)!;
      return `${i + 1}. lugar: ${f.lugar}; clima: ${f.clima}; ${f.postura}; lleva: ${f.ropa}; escena: ${f.escena}; usada: ${cuenta.get(r) ?? 0}`;
    })
    .join('\n');
  const r = await consultar<{ prenda: string; reveladora: boolean; numero: number; motivo: string; falta: string }>(
    MODELO_PAREJA,
    [
      { type: 'image', source: { type: 'url', url: foto } },
      {
        type: 'text',
        text: `Esta prenda es de una tienda de ropa americana vintage y la va a vestir una persona de ${quien} en una foto. Descripción: ${p.descripcion || 'sin descripción'}.${p.nota ? ` Nota del dueño: ${p.nota}.` : ''}

Escoge en qué foto se vería natural, como si la persona hubiera salido así vestida ese día. La prenda reemplaza a la que lleva en esa parte del cuerpo; el lugar y el resto de su ropa quedan igual.

Guíate por la ocasión de la prenda:
- Short de baño, boardshort o ropa de playa: solo playa, piscina, barco o costa con calor. Nunca ciudad, café ni interior.
- Short o conjunto deportivo: gimnasio, deporte o calle con calor, con zapatillas.
- Camisa: playa, barco, piscina o pueblo de costa tipo Santorini o Ibiza. Solo si es de franela o muy abrigada, campo o montaña.
- Casaca o abrigo: campo, bosque, montaña o nieve. Nieve para lo acolchado o muy abrigado; campo o montaña sin nieve para cortavientos y casacas ligeras.
- Polera gruesa: templado o frío. Short casual o polo: calor o templado, al aire libre.
- El resto de lo que lleva puesto debe combinar en estilo, color y clima.
Entre las que combinan igual de bien, prefiere la menos usada y, para prendas de abajo, a quien está parado o caminando.

Si ninguna combina de verdad, responde numero 0 y di qué foto falta: es mejor no hacerla que hacerla incoherente.

Fotos disponibles:
${lista}`,
      },
    ],
    ESQUEMA_PAREJA,
    4000,
  );
  if (r.reveladora) return { persona: null, falta: 'Esta prenda es muy destapada para hacerla con IA' };
  const persona = opciones[r.numero - 1];
  if (!persona) return { persona: null, falta: `Falta foto de modelo: ${r.falta || 'una que combine con esta prenda'}`.slice(0, 160) };
  return { persona, motivo: `${r.prenda} → ${r.motivo}` };
}
