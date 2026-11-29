// Función Edge: datos del catálogo público de una tienda.
//
// GET ?tienda=<slug>                 → tienda (nombre, logo, WhatsApp) + prendas
//                                      DISPONIBLES con precio.
// GET ?tienda=<slug>&prenda=<código> → fotos GRANDES (firmadas) de una prenda,
//                                      para cuando el cliente la abre.
//
// Es pública (se despliega con --no-verify-jwt) porque la abren los clientes
// sin cuenta; por eso solo devuelve lo que ya se ve en los grupos: nada de
// costos, clientes ni reservas.
//
// La lista usa la copia MEDIANA de cada foto (bucket público, URL fija): el
// celular del cliente la guarda en caché y no hay que firmar cientos de fotos
// en cada visita. La foto grande se firma solo de la prenda que se abre.
//
// El catálogo se mantiene solo: una prenda reservada o vendida (a mano o al
// aprobar en el agente) deja de salir en la siguiente carga.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const supabase = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** Firma de las fotos grandes (y de las que aún no tienen copia mediana). */
const FIRMA_SEGUNDOS = 60 * 60 * 24;
const MAX_PRENDAS = 1500;

function json(data: unknown, status = 200, cache = 'public, max-age=60') {
  return Response.json(data, {
    status,
    headers: { ...CORS, 'Cache-Control': status === 200 ? cache : 'no-store' },
  });
}

interface Foto {
  path: string;
  position: number;
  status?: string;
  thumb?: string | null;
}

const urlMediana = (ruta: string) => `${SUPABASE_URL}/storage/v1/object/public/item-thumbs/${ruta}`;

/** Fotos válidas de una prenda, en orden (la primera es la principal). */
function fotosDe(photos: unknown): Foto[] {
  return ((photos ?? []) as Foto[])
    .filter((p) => p.status !== 'failed')
    .sort((a, b) => a.position - b.position);
}

// ── Lo que se deduce de la descripción que la IA sacó de la foto ─────────

const sinTildes = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Familias de color del catálogo y las palabras con que la IA las nombra. */
const COLORES: Array<[string, string[]]> = [
  ['negro', ['negro', 'negra']],
  ['blanco', ['blanco', 'blanca', 'hueso', 'marfil']],
  ['gris', ['gris', 'plomo', 'jaspeado', 'jaspeada', 'plateado']],
  ['azul', ['azul', 'marino', 'navy', 'celeste', 'denim', 'indigo', 'turquesa']],
  ['verde', ['verde', 'oliva', 'militar', 'menta', 'esmeralda', 'lima']],
  ['rojo', ['rojo', 'roja', 'granate', 'vino', 'burdeos', 'guinda', 'coral']],
  ['rosado', ['rosado', 'rosada', 'rosa', 'fucsia', 'magenta']],
  ['morado', ['morado', 'morada', 'lila', 'purpura', 'violeta', 'lavanda']],
  ['amarillo', ['amarillo', 'amarilla', 'mostaza', 'dorado']],
  ['naranja', ['naranja', 'anaranjado', 'terracota', 'ladrillo']],
  ['marron', ['marron', 'cafe', 'camel', 'chocolate', 'tabaco', 'caramelo']],
  ['beige', ['beige', 'crema', 'arena', 'caqui', 'khaki', 'kaki', 'crudo', 'nude']],
];

/** El primer color que nombra la descripción: casi siempre es el de la prenda. */
function colorDe(desc: string | null): string | null {
  if (!desc) return null;
  const palabras = sinTildes(desc).split(/[^a-z]+/);
  for (const palabra of palabras) {
    for (const [familia, nombres] of COLORES) if (nombres.includes(palabra)) return familia;
  }
  return null;
}

function generoDe(gender: string | null, desc: string | null): string | null {
  if (gender) return gender;
  if (!desc) return null;
  const palabras = new Set(sinTildes(desc).split(/[^a-z]+/));
  const dama = ['mujer', 'dama', 'femenino', 'femenina'].some((p) => palabras.has(p));
  const varon = ['hombre', 'varon', 'caballero', 'masculino'].some((p) => palabras.has(p));
  if (dama && varon) return 'unisex';
  if (palabras.has('unisex')) return 'unisex';
  return dama ? 'dama' : varon ? 'varon' : null;
}

/** "polera gris jaspeado lino Massimo Dutti para hombre" → "Polera gris jaspeado lino". */
function tituloDe(desc: string | null, marca: string | null): string | null {
  if (!desc) return null;
  let texto = desc.trim();
  if (marca) {
    const i = sinTildes(texto).indexOf(sinTildes(marca));
    if (i > 12) texto = texto.slice(0, i).trim();
  }
  const palabras = texto.split(/\s+/).slice(0, 5).join(' ').replace(/\s+(para|de|con|y)$/i, '');
  return palabras ? palabras.charAt(0).toUpperCase() + palabras.slice(1) : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const params = new URL(req.url).searchParams;
  const slug = (params.get('tienda') ?? '').toLowerCase().trim();
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return json({ error: 'Catálogo no encontrado' }, 404);

  const { data: tienda } = await supabase
    .from('stores')
    .select(
      'id, name, logo_path, logo_dark, whatsapp_number, currency_symbol, catalog_enabled, catalog_delay_hours, share_deposit_cents, reserve_days',
    )
    .eq('catalog_slug', slug)
    .maybeSingle();
  if (!tienda || !tienda.catalog_enabled) return json({ error: 'Catálogo no encontrado' }, 404);

  // Opción B: las prendas nuevas esperan unas horas (los grupos las ven primero).
  const hasta = new Date(Date.now() - (tienda.catalog_delay_hours ?? 0) * 3_600_000).toISOString();

  // ── Una prenda: sus fotos grandes ──────────────────────────────────────
  const codigo = (params.get('prenda') ?? '').toUpperCase().trim();
  if (codigo) {
    if (!/^[A-Z0-9-]{3,20}$/.test(codigo)) return json({ error: 'Prenda no encontrada' }, 404);
    const { data: prenda } = await supabase
      .from('items_view')
      .select('code, photos')
      .eq('store_id', tienda.id)
      .eq('code', codigo)
      .eq('effective_status', 'available')
      .gt('price_cents', 0)
      .lte('created_at', hasta)
      .maybeSingle();
    if (!prenda) return json({ error: 'Prenda no encontrada' }, 404);

    const rutas = fotosDe(prenda.photos).map((p) => p.path);
    const { data } = await supabase.storage.from('item-photos').createSignedUrls(rutas, FIRMA_SEGUNDOS);
    const firmadas = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
    // Una hora en caché: volver a abrir la misma prenda no vuelve a bajar la foto.
    return json(
      { codigo: prenda.code, fotos: rutas.map((r) => firmadas.get(r)).filter(Boolean) },
      200,
      'public, max-age=3600',
    );
  }

  // ── El catálogo completo ───────────────────────────────────────────────
  const { data: filas, error } = await supabase
    .from('items_view')
    .select(
      'code, name, brand_name, size_label, category_name, category_emoji, gender, price_cents, photos, created_at, con_modelo, ai_tipo, ai_desc',
    )
    .eq('store_id', tienda.id)
    .eq('effective_status', 'available')
    .gt('price_cents', 0)
    .lte('created_at', hasta)
    .order('created_at', { ascending: false })
    .limit(MAX_PRENDAS);
  if (error) return json({ error: 'No se pudo cargar el catálogo' }, 500);

  // El catálogo es solo ropa: fuera las gorras (lo que la IA vio en la foto).
  const esGorra = (desc: string | null) => {
    const d = ` ${sinTildes(desc ?? '')} `;
    return d.includes('gorra') || d.includes('jockey') || d.startsWith(' cap ') || d.includes(' cap ');
  };

  const prendas = (filas ?? [])
    .filter((f) => !esGorra(f.ai_desc))
    .map((f) => ({ ...f, fotos: fotosDe(f.photos) }));

  // Solo se firman las fotos que todavía no tienen copia mediana (recién subidas).
  const porFirmar = prendas.flatMap((p) => p.fotos.filter((f) => !f.thumb).map((f) => f.path));
  const firmadas = new Map<string, string>();
  for (let i = 0; i < porFirmar.length; i += 500) {
    const { data } = await supabase.storage
      .from('item-photos')
      .createSignedUrls(porFirmar.slice(i, i + 500), FIRMA_SEGUNDOS);
    for (const d of data ?? []) if (d.path && d.signedUrl) firmadas.set(d.path, d.signedUrl);
  }

  const logo = tienda.logo_path
    ? supabase.storage.from('store-logos').getPublicUrl(tienda.logo_path).data.publicUrl
    : null;

  return json({
    tienda: {
      nombre: tienda.name,
      logo,
      // true = letras claras sobre fondo negro (el encabezado va en negro).
      logoOscuro: Boolean(tienda.logo_dark),
      whatsapp: tienda.whatsapp_number,
      simbolo: tienda.currency_symbol ?? 'S/',
      // Para el aviso "sepárala con S/10 · 5 días para completar".
      separa: (tienda.share_deposit_cents ?? 0) / 100,
      dias: tienda.reserve_days ?? null,
    },
    prendas: prendas
      .map((p) => ({
        codigo: p.code,
        nombre: p.name ?? tituloDe(p.ai_desc, p.brand_name),
        marca: p.brand_name,
        talla: p.size_label,
        categoria: p.category_name,
        emoji: p.category_emoji,
        tipo: p.ai_tipo ?? null,
        color: colorDe(p.ai_desc),
        genero: generoDe(p.gender, p.ai_desc),
        precio: p.price_cents / 100,
        fotos: p.fotos
          .map((f) => (f.thumb ? urlMediana(f.thumb) : firmadas.get(f.path)))
          .filter(Boolean),
        modelo: Boolean(p.con_modelo),
        nueva: Date.now() - Date.parse(p.created_at) < 3 * 86_400_000,
      }))
      .filter((p) => p.fotos.length > 0),
  });
});
