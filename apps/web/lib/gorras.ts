/**
 * Gorras: la IA las guarda como `accesorio` y las reconoce en la descripción
 * de la foto. Mismo criterio que usa el catálogo público para dejarlas fuera
 * (supabase/functions/catalogo-publico: `esGorra`).
 */
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function esGorra(desc: string | null | undefined): boolean {
  const d = ` ${sinTildes(desc ?? '')} `;
  return d.includes('gorra') || d.includes('jockey') || d.includes(' cap ');
}
