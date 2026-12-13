import { SUPABASE_ANON_KEY, SUPABASE_URL } from './env';

/**
 * Cliente no autenticado hacia la Función Edge registrar-pedido: el link
 * único y fijo por tienda donde un cliente registra su compra de punta a
 * punta, sin que la dueña tenga que crear el pedido primero.
 */
const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/registrar-pedido`;

function headers() {
  return { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };
}

export type DocType = 'DNI' | 'RUC' | 'CE';

export interface Agencia {
  id: number;
  name: string;
}

export interface DatosTiendaPublico {
  /** Logo de la tienda: undefined = la función aún no lo manda; null = sin logo. */
  logoUrl?: string | null;
  logoDark?: boolean;
  storeName: string;
  defaultPackageType: string;
  whatsappNumber: string | null;
  agencias: Agencia[];
}

export async function obtenerDatosTienda(
  storeId: string,
): Promise<{ data: DatosTiendaPublico | null; error: string | null }> {
  try {
    const respuesta = await fetch(`${FUNCTION_URL}?storeId=${storeId}`, { headers: headers() });
    const cuerpo = await respuesta.json();
    if (!respuesta.ok) return { data: null, error: cuerpo.error ?? 'No se pudo cargar' };
    return { data: cuerpo as DatosTiendaPublico, error: null };
  } catch {
    return { data: null, error: 'No se pudo conectar. Revisa tu internet e intenta de nuevo.' };
  }
}

export async function registrarPedido(
  storeId: string,
  form: FormData,
): Promise<{ code: string | null; esCorreccion: boolean; error: string | null }> {
  form.set('storeId', storeId);
  try {
    const respuesta = await fetch(FUNCTION_URL, { method: 'POST', headers: headers(), body: form });
    const cuerpo = await respuesta.json();
    if (!respuesta.ok) return { code: null, esCorreccion: false, error: cuerpo.error ?? 'No se pudo registrar' };
    return { code: cuerpo.code as string, esCorreccion: Boolean(cuerpo.esCorreccion), error: null };
  } catch {
    return {
      code: null,
      esCorreccion: false,
      error: 'No se pudo conectar. Revisa tu internet e intenta de nuevo.',
    };
  }
}

/** Una gorra del premio del registro (Más › Premio del registro). */
export interface GorraDelPremio {
  id: string;
  code: string;
  marca: string | null;
  precioNormalCents: number;
  premioCents: number;
  simbolo: string;
  thumbPath: string | null;
}

/**
 * Gorras que la dueña eligió para el premio y siguen disponibles. Si falla o
 * no hay ninguna, devuelve [] y el premio simplemente no aparece: nunca debe
 * estorbar al registro.
 */
export async function obtenerPremio(storeId: string): Promise<GorraDelPremio[]> {
  try {
    const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/rpc/premio_registro`, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_store: storeId }),
    });
    if (!respuesta.ok) return [];
    const filas = (await respuesta.json()) as Array<{
      id: string;
      code: string;
      marca: string | null;
      precio_normal_cents: number | null;
      premio_cents: number;
      simbolo: string | null;
      thumb_path: string | null;
    }>;
    return filas.map((f) => ({
      id: f.id,
      code: f.code,
      marca: f.marca,
      precioNormalCents: f.precio_normal_cents ?? 0,
      premioCents: f.premio_cents,
      simbolo: f.simbolo ?? 'S/',
      thumbPath: f.thumb_path,
    }));
  } catch {
    return [];
  }
}
