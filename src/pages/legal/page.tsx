import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';
import { BRAND } from '@/lib/brand';

type LegalKind = 'privacy' | 'cookies';

const legalCopy: Record<LegalKind, {
  title: string;
  description: string;
  sections: { title: string; body: string }[];
}> = {
  privacy: {
    title: 'Política de privacidad',
    description: 'Información sobre el tratamiento de datos personales en AS Noticias.',
    sections: [
      {
        title: 'Responsable',
        body: 'AS Noticias gestiona este portal informativo para ofrecer actualidad local de Archena, Valle de Ricote, Murcia y su entorno. Para cualquier consulta sobre privacidad puedes escribir a support@asnoticias.es.',
      },
      {
        title: 'Datos que tratamos',
        body: 'Tratamos los datos que facilitas al suscribirte a la newsletter, crear una cuenta, comentar, activar notificaciones o contactar con la redacción. También podemos registrar datos técnicos necesarios para seguridad, analítica básica y funcionamiento del sitio.',
      },
      {
        title: 'Finalidad',
        body: 'Usamos los datos para prestar el servicio solicitado, enviar comunicaciones informativas, gestionar preferencias, proteger el portal, medir el rendimiento editorial y cumplir obligaciones legales aplicables.',
      },
      {
        title: 'Comunicaciones',
        body: 'Los emails del portal se envían mediante proveedores tecnológicos como SendGrid. Puedes cancelar comunicaciones informativas desde los enlaces incluidos en los correos o solicitándolo a support@asnoticias.es.',
      },
      {
        title: 'Derechos',
        body: 'Puedes solicitar acceso, rectificación, supresión, oposición, limitación o portabilidad de tus datos escribiendo a support@asnoticias.es. Revisaremos la petición conforme a la normativa aplicable.',
      },
    ],
  },
  cookies: {
    title: 'Política de cookies',
    description: 'Información sobre cookies y tecnologías similares utilizadas por AS Noticias.',
    sections: [
      {
        title: 'Qué son las cookies',
        body: 'Las cookies son pequeños archivos o identificadores que permiten recordar preferencias, mantener funciones del portal y mejorar la experiencia de navegación.',
      },
      {
        title: 'Cookies necesarias',
        body: 'Usamos cookies o almacenamiento local necesarios para recordar preferencias básicas, iniciar sesión, mantener seguridad, registrar consentimiento y habilitar funciones como comentarios o notificaciones.',
      },
      {
        title: 'Medición y publicidad',
        body: 'Con tu permiso, el portal puede usar tecnologías de medición, rendimiento y publicidad para entender el uso del sitio y sostener el proyecto informativo.',
      },
      {
        title: 'Gestión',
        body: 'Puedes aceptar o rechazar cookies opcionales desde el aviso del sitio y también modificar permisos desde la configuración de tu navegador.',
      },
    ],
  },
};

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const copy = legalCopy[kind];

  useSEO({
    title: `${copy.title} | AS Noticias`,
    description: copy.description,
    canonicalUrl: `${BRAND.siteUrl}/${kind === 'privacy' ? 'privacy-policy' : 'cookie-policy'}`,
    ogType: 'website',
    ogTitle: `${copy.title} | AS Noticias`,
    ogDescription: copy.description,
  });

  return (
    <div className="min-h-screen bg-background-50">
      <Navbar />
      <main className="mx-auto max-w-[920px] px-4 pb-16 pt-28 md:px-6 md:pt-32">
        <p className="text-sm font-semibold text-[#087ea4]">AS Noticias</p>
        <h1 className="mt-2 font-heading text-4xl font-bold tracking-normal text-foreground-950 md:text-5xl">
          {copy.title}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-foreground-600">
          {copy.description}
        </p>
        <div className="mt-10 space-y-8">
          {copy.sections.map((section) => (
            <section key={section.title} className="border-t border-background-200 pt-6">
              <h2 className="font-heading text-xl font-bold text-foreground-950">{section.title}</h2>
              <p className="mt-3 text-base leading-relaxed text-foreground-700">{section.body}</p>
            </section>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
