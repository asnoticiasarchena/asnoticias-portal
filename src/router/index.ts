import { useNavigate } from "react-router-dom";
import { useRoutes } from "react-router-dom";
import { Suspense, createElement, useEffect } from "react";
import routes from "./config";
import PageLoader from "@/components/feature/PageLoader";

declare global {
  interface Window {
    REACT_APP_NAVIGATE: ReturnType<typeof useNavigate>;
  }
}

export function AppRoutes() {
  const element = useRoutes(routes);
  const navigate = useNavigate();
  useEffect(() => {
    window.REACT_APP_NAVIGATE = navigate;
  }, [navigate]);
  return createElement(
    Suspense,
    { fallback: createElement(PageLoader, { label: 'Cargando página' }) },
    element,
  );
}
