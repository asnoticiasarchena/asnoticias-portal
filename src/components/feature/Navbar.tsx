import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { BRAND } from '@/lib/brand';
import { categories } from '@/mocks/newsData';

interface NavbarProps {
  isHome?: boolean;
}

interface HeaderLink {
  to: string;
  label: string;
  icon: string;
  external?: boolean;
  locked?: boolean;
}

interface HeaderGroup {
  label: string;
  icon: string;
  links: HeaderLink[];
}

const territoryLinks: HeaderLink[] = [
  { to: '/busca?q=Europa', label: 'Europa', icon: 'ri-earth-line' },
  { to: '/busca?q=España', label: 'España', icon: 'ri-map-2-line' },
  { to: '/busca?q=Región%20de%20Murcia', label: 'Región de Murcia', icon: 'ri-map-pin-2-line' },
  { to: '/busca?q=Murcia', label: 'Murcia', icon: 'ri-building-2-line' },
  { to: '/busca?q=Archena', label: 'Archena', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Abarán', label: 'Abarán', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Blanca', label: 'Blanca', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Cieza', label: 'Cieza', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Ricote', label: 'Ricote', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Ojós', label: 'Ojós', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Ulea', label: 'Ulea', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Villanueva%20del%20Río%20Segura', label: 'Villanueva del Río Segura', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Ceutí', label: 'Ceutí', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Lorquí', label: 'Lorquí', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Molina%20de%20Segura', label: 'Molina de Segura', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Alguazas', label: 'Alguazas', icon: 'ri-map-pin-line' },
  { to: '/busca?q=Las%20Torres%20de%20Cotillas', label: 'Las Torres de Cotillas', icon: 'ri-map-pin-line' },
];

const suggestionPath = '/sugerir-pauta';

export default function Navbar({ isHome = false }: NavbarProps) {
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [accountHref, setAccountHref] = useState('/login');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    handleScroll();
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isLightHeader = scrolled;

  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  useEffect(() => {
    let active = true;

    const resolveAccountHref = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      if (active) setAccountHref(session ? '/conta' : '/login');
    };

    supabase.auth.getSession().then(({ data }) => {
      void resolveAccountHref(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      void resolveAccountHref(session);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const logoText = (
    <img
      src={isLightHeader ? BRAND.logoDark : BRAND.logoWhite}
      alt="AS Noticias"
      className="h-8 w-auto max-w-[132px] object-contain"
    />
  );

  const navStyle = `fixed top-0 left-0 w-full z-50 transition-all duration-300 ${
    isLightHeader
      ? 'bg-background-50 border-b border-background-200/70'
      : 'bg-neutral-950'
  }`;

  const linkStyle = (scrolled: boolean) =>
    `text-xs font-semibold whitespace-nowrap transition-colors hover:text-accent-500 ${
      scrolled ? 'text-foreground-700' : 'text-background-50/85'
    }`;

  const menuGroups: HeaderGroup[] = [
    {
      label: 'Temas',
      icon: 'ri-compass-3-line',
      links: categories.map((category) => ({
        to: `/?categoria=${encodeURIComponent(category.slug)}#noticias`,
        label: category.name,
        icon: category.icon,
      })),
    },
    {
      label: 'Territorios',
      icon: 'ri-map-pin-2-line',
      links: territoryLinks,
    },
    {
      label: 'Contenido',
      icon: 'ri-newspaper-line',
      links: [
        { to: '/noticias', label: 'Todas las noticias', icon: 'ri-newspaper-line' },
        { to: '/destaques', label: 'Destacados', icon: 'ri-star-line' },
        { to: '/categoria/opinion', label: 'Opinión', icon: 'ri-quill-pen-line' },
        { to: '/busca', label: 'Buscar', icon: 'ri-search-line' },
      ],
    },
    {
      label: 'AS Noticias',
      icon: 'ri-apps-2-line',
      links: [
        { to: BRAND.siteUrl, label: 'Portada', icon: 'ri-global-line', external: true },
        { to: suggestionPath, label: 'Sugerir pauta', icon: 'ri-lightbulb-flash-line' },
        { to: '/anunciar', label: 'Anúnciate con nosotros', icon: 'ri-megaphone-line' },
        { to: '/conta', label: 'Mi cuenta', icon: 'ri-user-settings-line' },
      ],
    },
  ];

  const dropdownPanelStyle = scrolled
    ? 'bg-background-50 border-background-200 text-foreground-950 shadow-lg'
    : 'bg-neutral-950 border-background-50/15 text-background-50 shadow-2xl';

  const dropdownItemStyle = scrolled
    ? 'text-foreground-700 hover:bg-background-100 hover:text-foreground-950'
    : 'text-background-50/80 hover:bg-background-50/10 hover:text-background-50';

  const handleSearchToggle = () => {
    setSearchOpen(!searchOpen);
    if (!searchOpen) {
      setSearchQuery('');
    }
  };

  const handleSearchSubmit = () => {
    const trimmed = searchQuery.trim();
    if (trimmed) {
      setSearchOpen(false);
      navigate(`/busca?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearchSubmit();
    }
  };

  return (
    <>
      <nav className={navStyle} role="navigation" aria-label="Navegación principal">
        <div className="max-w-[1400px] mx-auto px-4 md:px-6">
          <div className="flex items-center justify-between h-16">
            {/* Logo */}
            {isHome ? (
              <h1 className="flex items-center gap-2 group m-0">
                <Link to="/" className="flex items-center gap-2">
                  {logoText}
                </Link>
              </h1>
            ) : (
              <Link to="/" className="flex items-center gap-2 group">
                {logoText}
              </Link>
            )}

            {/* Desktop grouped nav */}
            <div className="hidden lg:flex items-center gap-1">
              {menuGroups.map((group) => (
                <div key={group.label} className="group relative">
                  <button
                    type="button"
                    className={`${linkStyle(scrolled)} flex items-center gap-1.5 rounded-full px-3 py-2 hover:bg-background-50/10 ${
                      scrolled ? 'hover:bg-background-100' : ''
                    }`}
                    aria-haspopup="menu"
                  >
                    <i className={group.icon} />
                    {group.label}
                    <i className="ri-arrow-down-s-line text-sm transition-transform group-hover:rotate-180" />
                  </button>
                  <div className="invisible absolute left-0 top-full w-64 pt-3 opacity-0 transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                    <div className={`max-h-[min(78vh,640px)] overflow-y-auto rounded-lg border p-2 ${dropdownPanelStyle}`} role="menu">
                      {group.links.map((link) => (
                        link.external ? (
                          <a
                            key={link.label}
                            href={link.to}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors ${dropdownItemStyle}`}
                            role="menuitem"
                          >
                            <i className={`${link.icon} text-base`} />
                            <span className="flex-1">{link.label}</span>
                            <i className="ri-external-link-line text-xs opacity-60" />
                          </a>
                        ) : link.to.startsWith('/#') ? (
                          <a
                            key={link.label}
                            href={link.to}
                            className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors ${dropdownItemStyle}`}
                            role="menuitem"
                          >
                            <i className={`${link.icon} text-base`} />
                            <span className="flex-1">{link.label}</span>
                            {link.locked && <i className="ri-lock-2-line text-xs opacity-70" />}
                          </a>
                        ) : (
                          <Link
                            key={link.label}
                            to={link.to}
                            className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors ${dropdownItemStyle}`}
                            role="menuitem"
                          >
                            <i className={`${link.icon} text-base`} />
                            <span className="flex-1">{link.label}</span>
                            {link.locked && <i className="ri-lock-2-line text-xs opacity-70" />}
                          </Link>
                        )
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Right side */}
            <div className="flex items-center gap-2">
              {/* Search - desktop */}
              <button
                onClick={handleSearchToggle}
                className={`hidden md:flex w-9 h-9 items-center justify-center rounded-full transition-all cursor-pointer ${
                  scrolled
                    ? 'bg-background-100 text-foreground-600 hover:bg-background-200/70'
                    : 'bg-background-50/15 text-background-50/90 hover:bg-background-50/25'
                }`}
                aria-label="Buscar noticias y temas"
                title="Buscar"
              >
                <i className="ri-search-line text-sm"></i>
              </button>

              <Link
                to={accountHref}
                className={`hidden md:flex h-9 items-center justify-center gap-2 rounded-full px-3 text-xs font-bold transition-all cursor-pointer ${
                  scrolled
                    ? 'text-foreground-500 hover:text-accent-700 hover:bg-background-100'
                    : 'text-background-50/55 hover:text-background-50 hover:bg-background-50/15'
                }`}
                aria-label={accountHref === '/conta' ? 'Mi cuenta' : 'Acceso'}
                title={accountHref === '/conta' ? 'Mi cuenta' : 'Acceso'}
              >
                <span>{accountHref === '/conta' ? 'Mi cuenta' : 'Acceso'}</span>
              </Link>

              {/* Mobile menu button */}
              <button
                onClick={() => setMobileOpen(!mobileOpen)}
                className={`lg:hidden w-9 h-9 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                  scrolled ? 'text-foreground-950' : 'text-background-50'
                }`}
                aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
                aria-expanded={mobileOpen}
              >
                <i className={`text-xl ${mobileOpen ? 'ri-close-line' : 'ri-menu-line'}`}></i>
              </button>
            </div>
          </div>

          {mobileOpen && (
            <div className="fixed inset-0 z-[70] bg-black/45 lg:hidden" role="dialog" aria-label="Menú principal" aria-modal="true">
              <button type="button" className="absolute inset-0 h-full w-full cursor-default" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} />
              <div className="absolute right-0 top-0 flex h-dvh w-[min(92vw,420px)] max-w-full flex-col overflow-hidden bg-background-50 shadow-2xl">
                <header className="flex h-16 shrink-0 items-center justify-between border-b border-background-200 px-4">
                  <img src={BRAND.logoDark} alt="AS Noticias" className="h-8 w-auto max-w-[132px] object-contain" />
                  <button type="button" onClick={() => setMobileOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100" aria-label="Cerrar menú">
                    <i className="ri-close-line text-xl" />
                  </button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-4 touch-pan-y" role="menu">
                {/* Mobile search */}
                <div className="px-2 mb-2">
                  <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-background-100 border border-background-200/70">
                    <i className="ri-search-line text-foreground-400"></i>
                    <input
                      type="text"
                      placeholder="Buscar noticias, municipios y temas..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const trimmed = searchQuery.trim();
                          if (trimmed) {
                            setMobileOpen(false);
                            setSearchOpen(false);
                            navigate(`/busca?q=${encodeURIComponent(trimmed)}`);
                          }
                        }
                      }}
                      className="flex-1 bg-transparent text-sm text-foreground-900 placeholder:text-foreground-400 outline-none"
                    />
                  </div>
                </div>
                {menuGroups.map((group) => (
                  <div key={group.label} className="border-t border-background-200/50 pt-3 first:border-t-0 first:pt-0">
                    <p className="px-4 pb-1 text-[11px] font-bold text-foreground-400">{group.label}</p>
                    {group.links.map((link) => (
                      link.external ? (
                        <a
                          key={link.label}
                          href={link.to}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setMobileOpen(false)}
                          className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-semibold text-foreground-700 transition-colors hover:bg-background-100"
                          role="menuitem"
                        >
                          <i className={`${link.icon} text-base`} />
                          <span className="flex-1">{link.label}</span>
                          <i className="ri-external-link-line text-xs text-foreground-400" />
                        </a>
                      ) : link.to.startsWith('/#') ? (
                        <a
                          key={link.label}
                          href={link.to}
                          onClick={() => setMobileOpen(false)}
                          className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-semibold text-foreground-700 transition-colors hover:bg-background-100"
                          role="menuitem"
                        >
                          <i className={`${link.icon} text-base`} />
                          <span className="flex-1">{link.label}</span>
                          {link.locked && <i className="ri-lock-2-line text-xs text-foreground-400" />}
                        </a>
                      ) : (
                        <Link
                          key={link.label}
                          to={link.to}
                          onClick={() => setMobileOpen(false)}
                          className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-semibold text-foreground-700 transition-colors hover:bg-background-100"
                          role="menuitem"
                        >
                          <i className={`${link.icon} text-base`} />
                          <span className="flex-1">{link.label}</span>
                          {link.locked && <i className="ri-lock-2-line text-xs text-foreground-400" />}
                        </Link>
                      )
                    ))}
                  </div>
                ))}
              </div>
                <footer className="shrink-0 border-t border-background-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <div className="grid grid-cols-2 gap-2">
                    <Link to="/sugerir-pauta" onClick={() => setMobileOpen(false)} className="flex h-11 items-center justify-center gap-2 rounded-md border border-background-200 text-sm font-semibold text-foreground-800">
                      <i className="ri-lightbulb-flash-line" />
                      Sugerir
                    </Link>
                    <Link to="/anunciar" onClick={() => setMobileOpen(false)} className="flex h-11 items-center justify-center gap-2 rounded-md border border-background-200 text-sm font-semibold text-foreground-800">
                      <i className="ri-megaphone-line" />
                      Anúnciate
                    </Link>
                    <Link to={accountHref} onClick={() => setMobileOpen(false)} className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-md bg-[#087ea4] text-sm font-bold text-white">
                      <i className="ri-user-line" />
                      {accountHref === '/conta' ? 'Mi cuenta' : 'Acceso'}
                    </Link>
                  </div>
                </footer>
              </div>
            </div>
          )}
        </div>
      </nav>

      {/* Search overlay modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-label="Buscar" aria-modal="true">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setSearchOpen(false)}></div>
          <div className="relative z-10 max-w-[640px] mx-auto mt-32 px-4">
            <div className="bg-background-50 rounded-2xl border border-background-200/70 shadow-lg overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4 border-b border-background-200/50">
                <i className="ri-search-line text-foreground-400 text-lg"></i>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Buscar noticias, municipios y temas..."
                  className="flex-1 bg-transparent text-base text-foreground-900 placeholder:text-foreground-400 outline-none"
                />
                <button
                  onClick={() => setSearchOpen(false)}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-background-100 transition-colors cursor-pointer text-foreground-500"
                >
                  <i className="ri-close-line"></i>
                </button>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs text-foreground-500 mb-3 font-semibold">Búsquedas rápidas</p>
                <div className="flex flex-wrap gap-2">
                  {['Archena', 'Valle de Ricote', 'Murcia', 'Deporte', 'Salud', 'Comercio', 'Entretenimiento', 'Sucesos', 'Agenda'].map((term) => (
                    <button
                      key={term}
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/busca?q=${encodeURIComponent(term)}`);
                      }}
                      className="px-3 py-1.5 rounded-full bg-background-100 text-xs text-foreground-600 font-medium hover:bg-accent-100 hover:text-accent-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
