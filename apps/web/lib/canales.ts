/** Por dónde escribe el cliente (agent_drafts.canal y los chats de HighLevel). */
export type Canal = 'whatsapp' | 'instagram' | 'facebook';

export const CANALES: Record<Canal, { nombre: string; insignia: string }> = {
  whatsapp: { nombre: 'WhatsApp', insignia: 'bg-[#dcfce7] text-[#052e16]' },
  instagram: { nombre: 'Instagram', insignia: 'bg-[#fce7f3] text-[#831843]' },
  facebook: { nombre: 'Facebook', insignia: 'bg-[#dbeafe] text-[#1e3a8a]' },
};

export function aCanal(valor: unknown): Canal {
  return valor === 'instagram' || valor === 'facebook' ? valor : 'whatsapp';
}
