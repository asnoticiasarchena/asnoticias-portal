import { Link } from 'react-router-dom';
import { BRAND } from '@/lib/brand';

const legalLinks = [
  { label: 'Términos y condiciones', href: `${BRAND.siteUrl}/terms-and-conditions` },
  { label: 'Política de privacidad', href: `${BRAND.siteUrl}/privacy-policy` },
  { label: 'Política de cookies', href: `${BRAND.siteUrl}/cookie-policy` },
];

const categoryLinks = [
  { label: 'Noticias', href: '/categoria/mercados' },
  { label: 'Deporte', href: '/categoria/economia' },
  { label: 'Salud', href: '/categoria/empresas' },
  { label: 'Comercio', href: '/categoria/geopolitica' },
  { label: 'Fiestas', href: '/categoria/agro' },
  { label: 'Opinión', href: '/categoria/opiniao' },
];

const socialLinks = [
  { name: 'Instagram', url: 'https://instagram.com/asnoticias.es', icon: 'ri-instagram-line' },
  { name: 'Facebook', url: 'https://asnoticias.es', icon: 'ri-facebook-circle-line' },
  { name: 'X', url: 'https://x.com/asnoticias_es', icon: 'ri-twitter-x-line' },
];

export default function Footer() {
  return (
    <footer className="border-t border-white/5 bg-black" role="contentinfo" aria-label="Pie de página AS Noticias">
      <div className="mx-auto max-w-[1400px] px-4 py-16 md:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <img src={BRAND.logoWhite} alt="AS Noticias" className="h-7 w-auto" />
            <p className="mt-4 text-sm leading-relaxed text-white/40">
              Noticias, agenda y servicio local para Archena, Valle de Ricote, Murcia y alrededores.
            </p>
            <div className="mt-6 flex items-center gap-3">
              {socialLinks.map((social) => (
                <a
                  key={social.name}
                  href={social.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.name}
                  className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-white/5 text-white/40 transition-all duration-300 hover:bg-[#087ea4]/10 hover:text-[#087ea4]"
                >
                  <i className={`${social.icon} text-lg`} aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-semibold uppercase tracking-widest text-white/60">Institucional</h4>
            <ul className="space-y-3">
              <li><Link to="/" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Inicio</Link></li>
              <li><Link to="/noticias" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Últimas noticias</Link></li>
              <li><Link to="/destaques" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Destacados</Link></li>
              <li><a href="mailto:support@asnoticias.es" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Contacto</a></li>
            </ul>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-semibold uppercase tracking-widest text-white/60">Categorías</h4>
            <ul className="space-y-3">
              {categoryLinks.map((link) => (
                <li key={link.href}>
                  <Link to={link.href} className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-semibold uppercase tracking-widest text-white/60">Cuenta</h4>
            <ul className="space-y-3">
              <li><Link to="/conta" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Mi cuenta</Link></li>
              <li><Link to="/login?redirect=/conta" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Acceso</Link></li>
            </ul>

            <h4 className="mb-4 mt-8 text-sm font-semibold uppercase tracking-widest text-white/60">Soporte</h4>
            <a href="mailto:support@asnoticias.es" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">
              support@asnoticias.es
            </a>
          </div>
        </div>

        <div className="mt-10 border-t border-white/5 pt-8">
          <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-white/40">Legal</h4>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {legalLinks.map((link) => (
              <a key={link.href} href={link.href} className="text-xs text-white/30 transition-colors hover:text-[#087ea4]">
                {link.label}
              </a>
            ))}
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-white/5 pt-6 sm:flex-row">
          <p className="text-xs text-white/25">&copy; {new Date().getFullYear()} AS Noticias. Todos los derechos reservados.</p>
          <p className="text-xs text-white/25">
            Hecho con <span aria-label="amor" role="img">❤️</span> por{' '}
            <a href="https://oformi.com.br" target="_blank" rel="noopener noreferrer" className="font-semibold text-white/40 transition-colors hover:text-[#087ea4]">
              Formi
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
