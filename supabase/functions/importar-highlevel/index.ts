// Función Edge: copia los contactos de HighLevel a Percha (tabla hl_contactos).
//
// 29/12/2026: el dueño deja HighLevel y Percha pasa a ser su CRM. Antes de
// cancelar se traen todos los contactos de la sub-cuenta con sus etiquetas.
// Se puede correr varias veces: actualiza por id de HighLevel, no duplica.
//
// Solo la clave de administración puede llamarla (se usa a mano, no hay cron).
// Responde cuántos contactos leyó y guardó.

import { createClient } from 'npm:@supabase/supabase-js@2';

const BASE = 'https://services.leadconnectorhq.com';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

function esClaveDeAdministracion(cabecera: string) {
  const token = cabecera.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  if (token === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return carga?.role === 'service_role';
  } catch {
    return false;
  }
}

async function hl(path: string, init: { method?: string; body?: unknown } = {}) {
  const token = Deno.env.get('HIGHLEVEL_TOKEN');
  if (!token) throw new Error('Falta el secreto HIGHLEVEL_TOKEN');
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Version: '2021-07-28',
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const texto = await res.text();
  if (!res.ok) throw new Error(`HighLevel ${res.status} en ${path}: ${texto.slice(0, 300)}`);
  return JSON.parse(texto);
}

type Contacto = Record<string, unknown> & { id: string };

/** Lee todos los contactos: primero con la búsqueda nueva; si falla, con la lista clásica. */
async function todosLosContactos(locationId: string): Promise<{ contactos: Contacto[]; via: string }> {
  const contactos: Contacto[] = [];
  try {
    for (let page = 1; page <= 200; page++) {
      const r = await hl('/contacts/search', { method: 'POST', body: { locationId, pageLimit: 100, page } });
      const lote = (r.contacts ?? []) as Contacto[];
      contactos.push(...lote);
      if (lote.length < 100 || (r.total && contactos.length >= r.total)) break;
    }
    return { contactos, via: 'search' };
  } catch (e) {
    if (contactos.length) throw e;
  }
  let despuesDeId = '';
  let despuesDe = '';
  for (let vuelta = 0; vuelta < 200; vuelta++) {
    const q = new URLSearchParams({ locationId, limit: '100' });
    if (despuesDeId) q.set('startAfterId', despuesDeId);
    if (despuesDe) q.set('startAfter', despuesDe);
    const r = await hl(`/contacts/?${q}`);
    const lote = (r.contacts ?? []) as Contacto[];
    contactos.push(...lote);
    despuesDeId = r.meta?.startAfterId ?? '';
    despuesDe = r.meta?.startAfter ? String(r.meta.startAfter) : '';
    if (lote.length < 100 || !despuesDeId) break;
  }
  return { contactos, via: 'lista' };
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function celular(v: unknown) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d) return null;
  return d.length === 11 && d.startsWith('51') ? d.slice(2) : d;
}

function nombreDe(c: Contacto) {
  const junto = (a: unknown, b: unknown) => [texto(a), texto(b)].filter(Boolean).join(' ') || null;
  return texto(c.contactName) ?? junto(c.firstName, c.lastName) ?? junto(c.firstNameRaw, c.lastNameRaw) ?? texto(c.name);
}

Deno.serve(async (req) => {
  if (!esClaveDeAdministracion(req.headers.get('Authorization') ?? '')) {
    return new Response('No autorizado', { status: 401 });
  }
  try {
    const { data: tiendas, error } = await admin
      .from('agent_settings')
      .select('store_id, hl_location_id')
      .not('hl_location_id', 'is', null);
    if (error) throw error;

    const resultado = [];
    for (const t of tiendas ?? []) {
      const { contactos, via } = await todosLosContactos(t.hl_location_id);
      const filas = contactos.map((c) => ({
        store_id: t.store_id,
        hl_contact_id: c.id,
        nombre: nombreDe(c),
        telefono: celular(c.phone),
        email: texto(c.email),
        etiquetas: Array.isArray(c.tags) ? (c.tags as unknown[]).map(String) : [],
        fuente: texto(c.source),
        creado_en_hl: texto(c.dateAdded),
        datos: c,
        importado_at: new Date().toISOString(),
      }));
      for (let i = 0; i < filas.length; i += 200) {
        const { error: e } = await admin
          .from('hl_contactos')
          .upsert(filas.slice(i, i + 200), { onConflict: 'store_id,hl_contact_id' });
        if (e) throw e;
      }
      resultado.push({ store_id: t.store_id, leidos: contactos.length, guardados: filas.length, via });
    }
    return Response.json({ ok: true, resultado });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
});
