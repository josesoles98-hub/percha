import { RegistrarForm } from '@/components/registrar/RegistrarForm';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

export default async function RegistrarPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  return (
    <div data-tema={temaDeTienda(storeId)} className="min-h-dvh bg-bg">
      <RegistrarForm storeId={storeId} />
    </div>
  );
}
