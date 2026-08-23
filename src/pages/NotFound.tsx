import { Link, useLocation } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';

export default function NotFound() {
  const location = useLocation();

  useSEO({
    title: 'Página não encontrada',
    description: 'A página que você procura não foi encontrada no AS Noticias. Navegue pelas notícias de Archena, Valle de Ricote y Murcia.',
    noIndex: true,
  });

  return (
    <main className="relative flex flex-col items-center justify-center h-screen text-center px-4 bg-background-50" role="main">
      <h1 className="absolute bottom-0 text-9xl md:text-[12rem] font-bold text-background-100 select-none pointer-events-none z-0" aria-hidden="true">
        404
      </h1>
      <div className="relative z-10">
        <h2 className="text-xl md:text-2xl font-semibold text-foreground-950 mt-6 font-heading">Página não encontrada</h2>
        <p className="mt-2 text-base text-foreground-400 font-mono text-sm">{location.pathname}</p>
        <p className="mt-4 text-base text-foreground-500 max-w-md">
          A página que você procura pode ter sido removida ou o endereço está incorreto.
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex items-center gap-2 bg-primary-500 text-background-50 px-6 py-3 rounded-full font-semibold text-sm hover:bg-primary-600 transition-all whitespace-nowrap cursor-pointer"
          title="Voltar para a portada do AS Noticias"
        >
          <i className="ri-arrow-left-line"></i>
          Voltar para a home
        </Link>
      </div>
    </main>
  );
}
