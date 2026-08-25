import { BRAND } from '@/lib/brand';

type PageLoaderProps = {
  label?: string;
  overlay?: boolean;
};

export default function PageLoader({ label = 'Cargando', overlay = false }: PageLoaderProps) {
  return (
    <main
      aria-busy="true"
      aria-label={label}
      className={[
        'flex min-h-screen items-center justify-center bg-background-50',
        overlay ? 'fixed inset-0 z-[9999]' : '',
      ].filter(Boolean).join(' ')}
    >
      <div className="flex flex-col items-center gap-5">
        <img src={BRAND.logoDark} alt="AS Noticias" className="h-14 w-auto max-w-[180px] object-contain" />
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-background-200 border-t-accent-600" aria-hidden="true" />
      </div>
    </main>
  );
}
