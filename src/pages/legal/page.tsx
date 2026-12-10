import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';
import { BRAND } from '@/lib/brand';

type LegalKind = 'terms' | 'privacy' | 'cookies';

type LegalSectionCopy = {
  title: string;
  body: string[];
};

const legalCopy: Record<LegalKind, {
  title: string;
  description: string;
  updatedAt: string;
  sections: LegalSectionCopy[];
}> = {
  terms: {
    title: 'Términos y condiciones',
    description: 'Condiciones de uso de AS Noticias, participación de lectores, contenidos, cuentas, comentarios, notificaciones y servicios del portal.',
    updatedAt: '25 de agosto de 2026',
    sections: [
      {
        title: 'Objeto del portal',
        body: [
          'AS Noticias es un portal informativo digital centrado en Archena, Valle de Ricote, Región de Murcia, Murcia y asuntos de interés general que puedan resultar relevantes para nuestra audiencia. El acceso al sitio implica la aceptación de estos términos.',
          'El portal ofrece noticias, agenda, opinión, contenidos de servicio público, comentarios, newsletters, alertas push, espacios publicitarios y herramientas editoriales internas. Algunas funciones pueden cambiar, ampliarse o suspenderse por motivos técnicos, editoriales, legales o de seguridad.',
        ],
      },
      {
        title: 'Uso permitido',
        body: [
          'Puedes leer, compartir enlaces, crear una cuenta, comentar, responder, dar “me gusta”, suscribirte a la newsletter o activar notificaciones siempre que uses el portal de forma lícita, respetuosa y compatible con su finalidad informativa.',
          'No está permitido intentar acceder a zonas restringidas, automatizar ataques, extraer datos de forma abusiva, suplantar identidades, publicar spam, insertar malware, vulnerar derechos de terceros, manipular métricas o usar el portal para difundir contenidos ilegales, discriminatorios, violentos, difamatorios, engañosos o contrarios a la buena fe.',
        ],
      },
      {
        title: 'Cuentas, acceso y seguridad',
        body: [
          'Para comentar, interactuar o acceder a determinadas áreas puede ser necesario crear una cuenta o recibir una invitación. La persona usuaria debe facilitar datos veraces, mantener la confidencialidad de sus credenciales y avisar a support@asnoticias.es si detecta un uso no autorizado.',
          'AS Noticias puede bloquear, limitar o eliminar cuentas cuando existan indicios razonables de abuso, fraude, incumplimiento de estos términos, riesgo para la seguridad del portal o requerimiento legal.',
        ],
      },
      {
        title: 'Comentarios, respuestas y “me gusta”',
        body: [
          'Los comentarios, respuestas, reacciones y “me gusta” son aportaciones voluntarias de los usuarios. Al publicarlos, autorizas a AS Noticias a mostrarlos, almacenarlos, moderarlos, ordenarlos, responderlos o retirarlos dentro del portal y sus servicios asociados.',
          'La responsabilidad sobre lo publicado por cada usuario corresponde a quien lo emite. AS Noticias podrá moderar o eliminar contenido ofensivo, repetitivo, comercial no autorizado, falso, lesivo para terceros, contrario a derechos de autor o que afecte a procesos judiciales, menores, víctimas, datos personales o seguridad pública.',
        ],
      },
      {
        title: 'Contenidos editoriales y fuentes',
        body: [
          'AS Noticias trabaja para ofrecer información clara, útil y contrastada. Las noticias pueden apoyarse en fuentes oficiales, notas públicas, medios, redes sociales verificables, documentos, imágenes, vídeos, agencias, colaboradores y herramientas tecnológicas de apoyo editorial.',
          'Las referencias, enlaces o menciones a terceros no implican respaldo pleno de sus opiniones, servicios o exactitud permanente. Si detectas un error relevante, puedes solicitar revisión escribiendo a support@asnoticias.es.',
        ],
      },
      {
        title: 'Automatización editorial e inteligencia artificial',
        body: [
          'El portal puede utilizar sistemas de radar informativo, automatización e inteligencia artificial para detectar pautas, resumir contexto, preparar borradores, optimizar imágenes, generar materiales de difusión o apoyar tareas editoriales.',
          'Estas herramientas son auxiliares. AS Noticias puede revisar, editar, aprobar, rechazar o retirar contenidos generados o sugeridos por sistemas automáticos. Ninguna herramienta automática sustituye la responsabilidad editorial del portal.',
        ],
      },
      {
        title: 'Propiedad intelectual',
        body: [
          'El diseño, marca, textos propios, estructura editorial, bases de datos, código, logotipos y elementos visuales del portal pertenecen a AS Noticias o a sus respectivos titulares/licenciatarios. Queda prohibida la reproducción masiva, scraping comercial, republicación sistemática o explotación no autorizada.',
          'Puedes compartir titulares, breves extractos y enlaces al contenido siempre que se cite AS Noticias, no se altere el sentido informativo y no se cree confusión sobre la autoría o titularidad.',
        ],
      },
      {
        title: 'Imágenes, vídeos e inserciones',
        body: [
          'Las noticias pueden incluir imágenes propias, imágenes facilitadas por fuentes, capturas, material institucional, piezas generadas o editadas con herramientas técnicas, vídeos e inserciones de terceros como redes sociales. Cuando corresponda, se procurará identificar fuente, autoría o referencia.',
          'Si consideras que algún material vulnera derechos, contacta con support@asnoticias.es indicando URL exacta, titular, prueba de titularidad y motivo de la solicitud.',
        ],
      },
      {
        title: 'Publicidad, patrocinios y enlaces comerciales',
        body: [
          'AS Noticias puede mostrar publicidad, bloques de Google AdSense, patrocinios, llamadas a anunciantes, contenidos promocionales o enlaces comerciales. La publicidad ayuda a financiar el proyecto y puede estar personalizada por terceros según sus propias políticas.',
          'Los anunciantes son responsables de sus productos, servicios, ofertas y materiales. La presencia de publicidad no implica recomendación editorial salvo que se indique expresamente.',
        ],
      },
      {
        title: 'Newsletter, push y comunicaciones',
        body: [
          'Al suscribirte a la newsletter o activar notificaciones push, autorizas el envío de comunicaciones informativas relacionadas con nuevas noticias, últimas horas, agenda, avisos relevantes y contenidos del portal.',
          'Puedes cancelar la newsletter desde los enlaces incluidos en los correos o solicitándolo por email. Las notificaciones push pueden desactivarse desde el navegador o desde las preferencias de cuenta cuando estés identificado.',
        ],
      },
      {
        title: 'Disponibilidad y responsabilidad',
        body: [
          'AS Noticias intenta mantener el portal disponible, seguro y actualizado, pero no garantiza ausencia total de interrupciones, errores, retrasos, pérdida de disponibilidad, fallos de terceros o cambios en enlaces externos.',
          'El contenido informativo no sustituye asesoramiento legal, médico, financiero, administrativo o profesional. Las decisiones basadas en la información publicada corresponden al lector, especialmente cuando dependan de datos que puedan cambiar.',
        ],
      },
      {
        title: 'Modificaciones',
        body: [
          'AS Noticias puede actualizar estos términos para reflejar cambios técnicos, legales, editoriales o de servicio. La versión vigente será la publicada en esta página, con su fecha de actualización.',
        ],
      },
    ],
  },
  privacy: {
    title: 'Política de privacidad',
    description: 'Información completa sobre el tratamiento de datos personales en AS Noticias.',
    updatedAt: '25 de agosto de 2026',
    sections: [
      {
        title: 'Responsable y contacto',
        body: [
          'AS Noticias gestiona este portal informativo para ofrecer actualidad local de Archena, Valle de Ricote, Murcia y su entorno. Para cualquier consulta sobre privacidad, ejercicio de derechos o comunicación sobre datos personales, puedes escribir a support@asnoticias.es.',
          'Si en el futuro se incorpora una sociedad titular, delegado de protección de datos u otro contacto formal, esta política se actualizará con esos datos identificativos.',
        ],
      },
      {
        title: 'Datos que tratamos',
        body: [
          'Tratamos los datos que facilitas al crear una cuenta, iniciar sesión, recuperar contraseña, aceptar una invitación editorial, comentar, responder, dar “me gusta”, suscribirte a newsletters, activar notificaciones push, contactar con la redacción o solicitar información comercial.',
          'También tratamos datos técnicos como dirección IP, identificadores de sesión, navegador, dispositivo, sistema operativo, URL visitada, hora de acceso, preferencias de cookies, idioma, registros de seguridad, métricas agregadas de lectura, identificadores de notificación push y datos necesarios para entregar emails o avisos.',
        ],
      },
      {
        title: 'Finalidades',
        body: [
          'Usamos los datos para prestar el servicio solicitado, gestionar cuentas, autenticar usuarios, permitir comentarios, respuestas y likes, administrar preferencias, enviar newsletters, emails transaccionales, invitaciones, códigos de acceso, recuperación de cuenta y notificaciones push.',
          'También podemos usarlos para moderación, prevención de abuso, seguridad, auditoría técnica, analítica editorial, medición de rendimiento, gestión publicitaria, atención al usuario, cumplimiento legal, defensa de derechos y mejora de contenidos y experiencia.',
        ],
      },
      {
        title: 'Base jurídica',
        body: [
          'Tratamos datos sobre la base de tu consentimiento cuando aceptas cookies opcionales, te suscribes a comunicaciones, activas notificaciones push o participas voluntariamente con comentarios y reacciones.',
          'Tratamos datos para ejecutar servicios solicitados cuando creas una cuenta, inicias sesión, recuperas acceso o usas funciones del portal. También podemos tratar datos por interés legítimo para seguridad, prevención de fraude, medición básica, mejora del servicio, defensa ante reclamaciones y funcionamiento editorial, siempre valorando tus derechos.',
          'En algunos casos tratamos datos para cumplir obligaciones legales o atender requerimientos válidos de autoridades.',
        ],
      },
      {
        title: 'Comentarios, likes y perfil público',
        body: [
          'Cuando comentas o respondes, el contenido publicado puede mostrarse junto a datos de perfil como nombre visible, avatar, fecha y relación con la noticia. Los “me gusta” pueden usarse para mostrar contadores, ordenar contenidos o construir actividad de perfil.',
          'No publiques datos personales de terceros, información sensible, datos de menores, direcciones, teléfonos, documentos, acusaciones no verificadas o contenido que no tengas derecho a difundir. AS Noticias puede retirar o moderar aportaciones para proteger derechos, seguridad o calidad editorial.',
        ],
      },
      {
        title: 'Newsletter y comunicaciones por email',
        body: [
          'Si te suscribes, guardamos tu email, estado de suscripción, fecha, origen de alta, preferencias y registros necesarios para enviar comunicaciones y acreditar consentimiento. Los emails pueden incluir noticias, resúmenes, últimas horas, agenda, avisos del portal y comunicaciones vinculadas a tu cuenta.',
          'El envío se realiza mediante proveedores como SendGrid u otros equivalentes. Puedes cancelar comunicaciones informativas desde los enlaces del correo o escribiendo a support@asnoticias.es. Los emails estrictamente transaccionales de seguridad, acceso o cuenta pueden enviarse aunque no recibas newsletter.',
        ],
      },
      {
        title: 'Notificaciones push',
        body: [
          'Si aceptas notificaciones del navegador, guardamos el endpoint técnico de la suscripción push, claves públicas necesarias para el envío, estado, fecha, agente de usuario y, si estás identificado, la relación con tu cuenta. Esto permite enviarte alertas de noticias nuevas o relevantes.',
          'Puedes revocar el permiso desde el navegador. Si una suscripción deja de funcionar o el navegador la revoca, podemos marcarla como inactiva o eliminarla.',
        ],
      },
      {
        title: 'Publicidad, analítica y medición',
        body: [
          'El portal puede usar Google AdSense, Google tag/Google Analytics, Meta Pixel y tecnologías publicitarias o de medición para mostrar anuncios, medir impresiones, analizar visitas, evitar fraude y financiar el proyecto. Google, Meta y sus socios pueden tratar datos conforme a sus propias políticas y a tus ajustes de consentimiento y navegador.',
          'También podemos usar analítica propia o de terceros para entender rendimiento editorial, páginas leídas, contenidos populares, errores técnicos y uso general del sitio. Cuando sea posible, trabajaremos con datos agregados o minimizados.',
        ],
      },
      {
        title: 'Proveedores y encargados',
        body: [
          'Para operar el portal usamos proveedores tecnológicos que pueden tratar datos por cuenta de AS Noticias, como hosting, base de datos, autenticación, almacenamiento, email, notificaciones, seguridad, análisis, generación de contenidos, automatización editorial y publicación social.',
          'Entre los proveedores o categorías actuales pueden estar Supabase, Vercel, SendGrid, Google, Anthropic, servicios de mensajería/notificación y herramientas de automatización. Solo se les facilita la información necesaria para prestar cada servicio.',
        ],
      },
      {
        title: 'Transferencias internacionales',
        body: [
          'Algunos proveedores pueden operar fuera del Espacio Económico Europeo. Cuando corresponda, AS Noticias procurará apoyarse en garantías adecuadas como cláusulas contractuales tipo, medidas técnicas, proveedores con marcos de cumplimiento reconocidos o configuraciones que reduzcan la exposición de datos.',
        ],
      },
      {
        title: 'Conservación',
        body: [
          'Conservamos los datos mientras sean necesarios para la finalidad correspondiente: cuentas activas, comentarios publicados, suscripciones vigentes, registros de seguridad, obligaciones legales, defensa de reclamaciones o mantenimiento del histórico editorial.',
          'Podemos anonimizar, bloquear o eliminar datos cuando ya no sean necesarios, cuando retires el consentimiento aplicable o cuando proceda por obligación legal. Algunos contenidos editoriales o comentarios pueden mantenerse si existe interés informativo, legal o de integridad de conversación, aplicando medidas proporcionadas.',
        ],
      },
      {
        title: 'Derechos',
        body: [
          'Puedes solicitar acceso, rectificación, supresión, oposición, limitación, portabilidad, retirada de consentimiento o no ser objeto de decisiones individuales automatizadas escribiendo a support@asnoticias.es. Para proteger tu seguridad, podremos pedir información adicional que permita verificar tu identidad.',
          'También puedes presentar una reclamación ante la autoridad de control competente si consideras que el tratamiento no se ajusta a la normativa aplicable.',
        ],
      },
      {
        title: 'Menores',
        body: [
          'El portal no está dirigido específicamente a menores. Si detectamos datos de menores tratados sin base adecuada, podremos eliminarlos o limitar su uso. No deben publicarse datos de menores en comentarios o envíos sin autorización suficiente.',
        ],
      },
      {
        title: 'Seguridad',
        body: [
          'Aplicamos medidas razonables de seguridad técnica y organizativa, incluyendo control de acceso, autenticación, separación de permisos, registros, revisión de secretos, cifrado en tránsito y limitación de exposición pública. Ningún sistema conectado a Internet puede garantizar seguridad absoluta, pero trabajamos para reducir riesgos y responder ante incidentes.',
        ],
      },
      {
        title: 'Cambios en esta política',
        body: [
          'Podemos actualizar esta política para reflejar cambios legales, técnicos o funcionales. La versión aplicable será la publicada en esta página con su fecha de actualización.',
        ],
      },
    ],
  },
  cookies: {
    title: 'Política de cookies',
    description: 'Información sobre cookies, almacenamiento local, píxeles, identificadores y tecnologías similares utilizadas por AS Noticias.',
    updatedAt: '25 de agosto de 2026',
    sections: [
      {
        title: 'Qué son las cookies y tecnologías similares',
        body: [
          'Las cookies son pequeños archivos que se guardan en el navegador. También usamos tecnologías similares como localStorage, sessionStorage, service workers, identificadores de sesión, píxeles, etiquetas publicitarias o suscripciones push.',
          'Estas tecnologías permiten recordar preferencias, iniciar sesión, cargar noticias, medir uso, proteger el portal, mostrar publicidad, gestionar consentimiento y habilitar funciones como comentarios, likes, newsletter o notificaciones.',
        ],
      },
      {
        title: 'Cookies y almacenamiento necesarios',
        body: [
          'Son imprescindibles para que el portal funcione. Incluyen preferencias de consentimiento, sesión de Supabase, estado de autenticación, seguridad, carga de noticias, cache básico del feed, preferencias de interfaz, protección contra abuso y funcionamiento de formularios.',
          'Estas tecnologías no requieren consentimiento previo cuando son estrictamente necesarias para prestar el servicio solicitado o mantener la seguridad del sitio.',
        ],
      },
      {
        title: 'Cookies de preferencias',
        body: [
          'Permiten recordar decisiones como aceptación o rechazo de cookies opcionales, estado del aviso de notificaciones, idioma, preferencias de cuenta, ajustes de newsletter, notificaciones, seguridad y elementos de experiencia que facilitan la navegación.',
        ],
      },
      {
        title: 'Cookies de medición y analítica',
        body: [
          'Nos ayudan a entender qué contenidos se leen, qué páginas funcionan mejor, errores técnicos, rendimiento, interacción con artículos, búsquedas, comentarios, likes y evolución editorial. Podemos usar medición propia, Google tag/Google Analytics y servicios equivalentes.',
          'Cuando sea posible, se usan métricas agregadas o minimizadas. Algunas mediciones pueden depender de tu consentimiento, de la configuración del navegador o de políticas de terceros.',
        ],
      },
      {
        title: 'Cookies publicitarias',
        body: [
          'El portal puede mostrar anuncios mediante Google AdSense, usar Meta Pixel y activar otras tecnologías de marketing. Estas herramientas pueden medir impresiones, clics, conversiones, rendimiento de campañas, prevenir fraude, limitar frecuencia, personalizar anuncios o seleccionar publicidad contextual.',
          'Google, Meta/Facebook y sus socios pueden instalar o leer cookies conforme a sus políticas, a tus ajustes de consentimiento y a la configuración de tu navegador. Puedes revisar la configuración publicitaria de Google y Meta desde sus herramientas oficiales.',
        ],
      },
      {
        title: 'Newsletter, email y píxeles',
        body: [
          'Los emails enviados por el portal pueden incluir tecnologías de medición del proveedor para registrar entrega, rebotes, aperturas o clics, salvo que estén desactivadas en una campaña concreta. Estas métricas ayudan a operar correctamente la newsletter y detectar problemas técnicos.',
        ],
      },
      {
        title: 'Notificaciones push y service worker',
        body: [
          'Si aceptas notificaciones, el navegador registra una suscripción push y un service worker para recibir avisos aunque el portal no esté abierto. La suscripción puede incluir endpoint técnico, claves públicas, navegador, estado y fecha de actualización.',
          'Puedes desactivar las notificaciones desde los permisos del navegador o desde las preferencias de cuenta cuando estés identificado.',
        ],
      },
      {
        title: 'Cookies de terceros e inserciones',
        body: [
          'Algunas noticias pueden incluir vídeos, publicaciones de Instagram, X/Twitter, Facebook, mapas, widgets, fuentes, anuncios u otros recursos externos. Al interactuar con ellos, esos terceros pueden usar sus propias cookies o identificadores bajo sus políticas.',
          'AS Noticias intenta limitar integraciones innecesarias, pero algunas son relevantes para mostrar fuentes, contexto visual o material original de una noticia.',
        ],
      },
      {
        title: 'Cómo gestionar o borrar cookies',
        body: [
          'Puedes aceptar o rechazar cookies opcionales desde el aviso del sitio. También puedes borrar cookies, bloquear terceros, limitar seguimiento o revocar permisos desde la configuración de tu navegador.',
          'Si bloqueas cookies o almacenamiento necesario, algunas funciones pueden dejar de funcionar: inicio de sesión, comentarios, likes, newsletter, preferencias, notificaciones o carga correcta de ciertas partes del portal.',
        ],
      },
      {
        title: 'Duración',
        body: [
          'La duración depende de cada tecnología. Algunas se eliminan al cerrar sesión o navegador; otras permanecen para recordar consentimiento, seguridad, sesión, preferencias o suscripción push. Los proveedores externos pueden aplicar sus propios plazos.',
        ],
      },
      {
        title: 'Actualizaciones',
        body: [
          'Esta política puede actualizarse cuando cambien cookies, proveedores, funcionalidades o requisitos legales. La versión vigente será siempre la publicada en esta página.',
        ],
      },
    ],
  },
};

function canonicalPath(kind: LegalKind) {
  if (kind === 'terms') return 'terms-and-conditions';
  if (kind === 'privacy') return 'privacy-policy';
  return 'cookie-policy';
}

function legalNav(kind: LegalKind) {
  return [
    { label: 'Términos y condiciones', href: `${BRAND.siteUrl}/terms-and-conditions`, active: kind === 'terms' },
    { label: 'Política de privacidad', href: `${BRAND.siteUrl}/privacy-policy`, active: kind === 'privacy' },
    { label: 'Política de cookies', href: `${BRAND.siteUrl}/cookie-policy`, active: kind === 'cookies' },
  ];
}

function LegalSection({ section }: { section: LegalSectionCopy }) {
  return (
    <section className="border-t border-background-200 pt-7">
      <h2 className="font-heading text-2xl font-bold leading-tight text-foreground-950">{section.title}</h2>
      <div className="mt-4 space-y-4">
        {section.body.map((paragraph) => (
          <p key={paragraph} className="text-base leading-relaxed text-foreground-700">
            {paragraph}
          </p>
        ))}
      </div>
    </section>
  );
}

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const copy = legalCopy[kind];

  useSEO({
    title: `${copy.title} | AS Noticias`,
    description: copy.description,
    canonicalUrl: `${BRAND.siteUrl}/${canonicalPath(kind)}`,
    ogType: 'website',
    ogTitle: `${copy.title} | AS Noticias`,
    ogDescription: copy.description,
  });

  return (
    <div className="min-h-screen bg-background-50">
      <Navbar />
      <main className="mx-auto max-w-[980px] px-4 pb-16 pt-28 md:px-6 md:pt-32">
        <p className="text-sm font-semibold text-[#087ea4]">AS Noticias</p>
        <h1 className="mt-2 font-heading text-4xl font-bold tracking-normal text-foreground-950 md:text-5xl">
          {copy.title}
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-foreground-600">
          {copy.description}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-background-100 px-3 py-1 font-semibold text-foreground-600">
            Última actualización: {copy.updatedAt}
          </span>
          {legalNav(kind).map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                link.active
                  ? 'bg-[#087ea4] text-white'
                  : 'bg-background-100 text-foreground-600 hover:bg-background-200 hover:text-foreground-950'
              }`}
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="mt-10 space-y-9">
          {copy.sections.map((section) => (
            <LegalSection key={section.title} section={section} />
          ))}
        </div>
        <div className="mt-12 rounded-lg border border-background-200 bg-white p-5 text-sm leading-relaxed text-foreground-600">
          Para cualquier consulta sobre estas condiciones o políticas, escribe a{' '}
          <a href="mailto:support@asnoticias.es" className="font-semibold text-[#087ea4] underline underline-offset-4">
            support@asnoticias.es
          </a>
          .
        </div>
      </main>
      <Footer />
    </div>
  );
}
