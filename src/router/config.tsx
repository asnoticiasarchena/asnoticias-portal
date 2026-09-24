import { Navigate, type RouteObject } from "react-router-dom";
import { lazy } from "react";

const NotFound = lazy(() => import("../pages/NotFound"));
const Home = lazy(() => import("../pages/home/page"));
const NewsDetail = lazy(() => import("../pages/news/page"));
const CategoryPage = lazy(() => import("../pages/category/page"));
const AllNewsPage = lazy(() => import("../pages/all-news/page"));
const HighlightsPage = lazy(() => import("../pages/highlights/page"));
const SearchPage = lazy(() => import("../pages/search/page"));
const LoginPage = lazy(() => import("../pages/login/page"));
const EditorialPage = lazy(() => import("../pages/editorial/page"));
const AuthorPage = lazy(() => import("../pages/author/page"));
const AuthCallbackPage = lazy(() => import("../pages/auth/callback"));
const LegacyEditRedirect = lazy(() => import("./LegacyEditRedirect"));
const LegalPage = lazy(() => import("../pages/legal/page"));
const SuggestionPage = lazy(() => import("../pages/suggestion/page"));
const AdvertisePage = lazy(() => import("../pages/advertise/page"));
const ShortLinkRedirectPage = lazy(() => import("../pages/short-link/page"));

const routes: RouteObject[] = [
  {
    path: "/",
    element: <Home />,
  },
  {
    path: "/agenda",
    element: <Navigate to="/noticias" replace />,
  },
  {
    path: "/noticia/:id",
    element: <NewsDetail />,
  },
  {
    path: "/noticias/:id",
    element: <NewsDetail />,
  },
  {
    path: "/preview/:id",
    element: <NewsDetail />,
  },
  {
    path: "/categoria/:slug",
    element: <CategoryPage />,
  },
  {
    path: "/noticias",
    element: <AllNewsPage />,
  },
  {
    path: "/destaques",
    element: <HighlightsPage />,
  },
  {
    path: "/busca",
    element: <SearchPage />,
  },
  {
    path: "/sugerir-pauta",
    element: <SuggestionPage />,
  },
  {
    path: "/anunciar",
    element: <AdvertisePage />,
  },
  {
    path: "/l/:code",
    element: <ShortLinkRedirectPage kind="l" />,
  },
  {
    path: "/r/:code",
    element: <ShortLinkRedirectPage kind="r" />,
  },
  {
    path: "/analises",
    element: <Navigate to="/noticias" replace />,
  },
  {
    path: "/analise/:id",
    element: <Navigate to="/noticias" replace />,
  },
  {
    path: "/login",
    element: <LoginPage />,
  },
  {
    path: "/auth/callback",
    element: <AuthCallbackPage />,
  },
  {
    path: "/terms-and-conditions",
    element: <LegalPage kind="terms" />,
  },
  {
    path: "/privacy-policy",
    element: <LegalPage kind="privacy" />,
  },
  {
    path: "/cookie-policy",
    element: <LegalPage kind="cookies" />,
  },
  {
    path: "/perfil",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/monitor-institucional",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/assine-opiniao",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/obrigado-opiniao",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/conta",
    element: <EditorialPage />,
  },
  {
    path: "/conta/studio",
    element: <EditorialPage />,
  },
  {
    path: "/conta/studio/:studioPanel",
    element: <EditorialPage />,
  },
  {
    path: "/conta/monitor-institucional",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/conta/novo",
    element: <EditorialPage />,
  },
  {
    path: "/conta/anuncios",
    element: <EditorialPage />,
  },
  {
    path: "/conta/anuncios/:paymentState",
    element: <EditorialPage />,
  },
  {
    path: "/conta/publicidad",
    element: <EditorialPage />,
  },
  {
    path: "/conta/:postId/editar",
    element: <EditorialPage />,
  },
  {
    path: "/editorial",
    element: <Navigate to="/conta" replace />,
  },
  {
    path: "/editorial/novo",
    element: <Navigate to="/conta/novo" replace />,
  },
  {
    path: "/editorial/:postId/editar",
    element: <LegacyEditRedirect />,
  },
  {
    path: "/:authorHandle",
    element: <AuthorPage />,
  },
  {
    path: "*",
    element: <NotFound />,
  },
];

export default routes;
