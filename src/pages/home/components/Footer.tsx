import { Link } from 'react-router-dom';
import { BRAND } from '@/lib/brand';

const legalLinks = [
  { label: 'Términos y condiciones', href: `${BRAND.siteUrl}/terms-and-conditions` },
  { label: 'Política de privacidad', href: `${BRAND.siteUrl}/privacy-policy` },
  { label: 'Política de cookies', href: `${BRAND.siteUrl}/cookie-policy` },
];

const categoryLinks = [
  { label: 'Noticias', href: '/categoria/noticias' },
  { label: 'Deporte', href: '/categoria/deporte' },
  { label: 'Salud', href: '/categoria/salud' },
  { label: 'Comercio', href: '/categoria/comercio' },
  { label: 'Entretenimiento', href: '/categoria/entretenimiento' },
  { label: 'Opinión', href: '/categoria/opinion' },
];

const socialLinks = [
  { name: 'Instagram AS Noticias', url: 'https://www.instagram.com/asnoticias.es', icon: 'ri-instagram-line' },
  { name: 'Facebook AS Noticias', url: 'https://www.facebook.com/asnoticias.es', icon: 'ri-facebook-circle-line' },
  { name: 'X AS Noticias', url: 'https://x.com/archenanoticias', icon: 'ri-twitter-x-line' },
  { name: 'Threads AS Noticias', url: 'https://www.threads.com/@asnoticias.es', icon: 'ri-threads-line' },
  { name: 'LinkedIn AS Noticias', url: 'https://www.linkedin.com/in/archena-segura-noticias-7b0b78431/', icon: 'ri-linkedin-box-fill' },
  { name: 'YouTube AS Noticias', url: 'https://www.youtube.com/@archenanoticias', icon: 'ri-youtube-line' },
];

const suggestionPath = '/sugerir-pauta';

export function SuggestionCta() {
  return (
    <section className="border-t border-background-200/80 bg-background-50 px-4 py-10 md:px-6" aria-label="Enviar sugerencia de pauta">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-5 rounded-xl border border-background-200 bg-white p-5 shadow-sm md:flex-row md:items-center md:justify-between md:p-7">
        <div>
          <h2 className="mt-1 font-heading text-2xl font-bold text-foreground-950">¿Tienes una pista o una historia local?</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-foreground-500">
            Envíanos una sugerencia de pauta con los datos, enlaces o material de referencia y la revisamos en redacción.
          </p>
        </div>
        <Link
          to={suggestionPath}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-[#087ea4] px-5 text-sm font-bold text-white transition hover:bg-[#066a8c]"
        >
          <i className="ri-lightbulb-flash-line" />
          Sugerir pauta
        </Link>
      </div>
    </section>
  );
}

export default function Footer() {
  return (
    <>
      <footer className="border-t border-white/5 bg-black" role="contentinfo" aria-label="Pie de página AS Noticias">
        <div className="mx-auto max-w-[1400px] px-4 py-16 md:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <img src={BRAND.logoWhite} alt="AS Noticias" className="h-14 w-auto" />
            <p className="mt-4 text-sm leading-relaxed text-white/40">
              Noticias, agenda y servicio local para Archena, Valle de Ricote, Murcia y alrededores.
            </p>
            <div className="mt-6 flex items-center gap-3">
              {socialLinks.map((social) => (
                <a
                  key={social.url}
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
            <h4 className="mb-5 text-sm font-semibold text-white/60">Institucional</h4>
            <ul className="space-y-3">
              <li><Link to="/" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Inicio</Link></li>
              <li><Link to="/noticias" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Últimas noticias</Link></li>
              <li><Link to="/destaques" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Destacados</Link></li>
              <li><Link to={suggestionPath} className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Sugerir pauta</Link></li>
              <li><Link to="/anunciar" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Anúnciate con nosotros</Link></li>
              <li><a href="mailto:support@asnoticias.es" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Contacto</a></li>
            </ul>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-semibold text-white/60">Categorías</h4>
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
            <h4 className="mb-5 text-sm font-semibold text-white/60">Cuenta</h4>
            <ul className="space-y-3">
              <li><Link to="/conta" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Mi cuenta</Link></li>
              <li><Link to="/login?redirect=/conta" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">Acceso</Link></li>
            </ul>

            <h4 className="mb-4 mt-8 text-sm font-semibold text-white/60">Soporte</h4>
            <a href="mailto:support@asnoticias.es" className="text-sm text-white/40 transition-colors hover:text-[#087ea4]">
              support@asnoticias.es
            </a>
          </div>
        </div>

        <div className="mt-10 border-t border-white/5 pt-8">
          <h4 className="mb-4 text-xs font-semibold text-white/40">Legal</h4>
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
    </>
  );
}
