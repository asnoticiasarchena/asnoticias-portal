import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('VITE_PUBLIC_SUPABASE_URL/SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son obligatorios.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function makeCover(post) {
  const response = await fetch(post.imageSourceUrl);
  if (!response.ok) throw new Error(`No se pudo descargar la imagen de ${post.slug}: ${response.status}`);
  const input = Buffer.from(await response.arrayBuffer());
  const buffer = await sharp(input)
    .resize(1536, 864, { fit: 'cover', position: 'attention' })
    .webp({ quality: 88 })
    .toBuffer();
  const objectPath = `seed/${post.slug}.webp`;
  const { error } = await supabase.storage.from('post-images').upload(objectPath, buffer, {
    contentType: 'image/webp',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
  return data.publicUrl;
}

const posts = [
  {
    slug: 'archena-renueva-la-iluminacion-led-del-campo-de-futbol-y-reduce-el-consumo-electrico',
    title: 'Archena renueva la iluminación LED del campo de fútbol y reduce el consumo eléctrico',
    subtitle: 'El Ayuntamiento sitúa el ahorro energético y la mejora de las instalaciones deportivas en el centro de la actuación municipal.',
    summary: 'La renovación de la iluminación del campo de fútbol municipal permitirá reducir el consumo eléctrico y mejorar las condiciones de uso de una instalación clave para clubes, escuelas y familias de Archena.',
    category: 'economia',
    tags: ['Archena', 'deporte', 'ahorro energético', 'campo de fútbol', 'Ayuntamiento de Archena'],
    imageSourceUrl: 'https://archena.es/images/2018/07/25/37723354_1017739855062210_6880771902952964096_n1.jpg',
    image_alt: 'Iluminación LED en una instalación deportiva',
    image_caption: 'Campo de fútbol municipal de Archena. Foto: Ayuntamiento de Archena.',
    sourceName: 'Ayuntamiento de Archena',
    sourceUrl: 'https://www.archena.es/',
    published_at: '2026-08-23T10:00:00+02:00',
    isBreaking: true,
    content: [
      'Archena incorpora una nueva mejora en sus instalaciones deportivas con la renovación de la iluminación LED del campo de fútbol municipal. La actuación, difundida por el Ayuntamiento el sábado 22 de agosto de 2026, apunta a una reducción del 65 % en el consumo eléctrico, un dato relevante en un espacio que concentra entrenamientos, competiciones y actividad de base durante buena parte del año.',
      'La medida tiene una lectura doble para el municipio. Por un lado, mejora las condiciones de uso de una infraestructura utilizada por clubes, escuelas deportivas y familias. Por otro, reduce el gasto energético asociado al mantenimiento cotidiano del recinto, una partida que en instalaciones con uso intensivo puede tener impacto directo en la gestión municipal.',
      'El cambio a tecnología LED suele traducirse en una iluminación más estable, menor consumo y una vida útil superior frente a sistemas más antiguos. En un campo de fútbol, esa mejora no es únicamente técnica: afecta a la visibilidad de jugadores, entrenadores, árbitros y público, especialmente en horarios de tarde y noche, cuando muchas actividades deportivas locales dependen de una buena iluminación.',
      'Para Archena, el anuncio encaja con una línea de actuaciones en espacios públicos que buscan combinar eficiencia, servicio ciudadano y mantenimiento de instalaciones. El deporte local necesita recintos cuidados para sostener calendarios, entrenamientos de base y eventos que también atraen movimiento a comercios y hostelería próximos.',
      'El ahorro previsto también abre una conversación sobre sostenibilidad práctica. Más allá de grandes discursos, la reducción de consumo en edificios y equipamientos municipales tiene efecto acumulado: menos gasto, menor demanda energética y mayor capacidad para reinvertir en conservación, programación deportiva o mejoras complementarias.',
      'La noticia llega en un momento en el que los municipios del Valle de Ricote compiten por ofrecer mejores servicios sin disparar costes estructurales. En ese contexto, las actuaciones de eficiencia energética son una vía concreta para modernizar espacios públicos y responder a demandas vecinales con beneficios medibles.',
    ],
  },
  {
    slug: 'archena-atiende-a-675-jovenes-con-su-servicio-de-apoyo-psicosocial',
    title: 'Archena atiende a 675 jóvenes con su Servicio de Apoyo Psicosocial',
    subtitle: 'El balance municipal refuerza el peso de la salud emocional juvenil como asunto público de primer orden.',
    summary: 'El Servicio de Apoyo Psicosocial de Archena atendió a 675 jóvenes durante el último año, según el Ayuntamiento, consolidando una herramienta clave para prevención, orientación y acompañamiento.',
    category: 'empresas',
    tags: ['Archena', 'salud', 'juventud', 'apoyo psicosocial', 'servicios sociales'],
    imageSourceUrl: 'https://img.europapress.es/fotoweb/fotonoticia_20251007120320_1200.jpg',
    image_alt: 'Atención psicológica y acompañamiento juvenil',
    image_caption: 'Presentación de un programa municipal vinculado al cuidado juvenil en Archena. Foto: Europa Press.',
    sourceName: 'Ayuntamiento de Archena',
    sourceUrl: 'https://www.archena.es/',
    published_at: '2026-08-23T09:30:00+02:00',
    isBreaking: false,
    content: [
      'El Ayuntamiento de Archena ha situado en 675 el número de jóvenes atendidos por su Servicio de Apoyo Psicosocial durante el último año. La cifra, publicada dentro de la actualidad municipal de agosto de 2026, refleja la dimensión que han adquirido la prevención, la escucha y el acompañamiento emocional entre adolescentes y jóvenes del municipio.',
      'El dato no debe leerse únicamente como una estadística asistencial. En una localidad como Archena, donde la vida educativa, familiar, deportiva y social está muy conectada, un servicio de estas características puede convertirse en una puerta de entrada temprana para detectar malestar, orientar a familias y evitar que problemas incipientes se agraven.',
      'La salud mental juvenil ha pasado de ser un asunto tratado casi siempre en privado a formar parte de la agenda pública. Los ayuntamientos, aunque no sustituyen a los recursos sanitarios especializados, sí tienen capacidad para crear espacios cercanos, accesibles y menos intimidantes para quienes necesitan una primera orientación.',
      'La atención psicosocial puede incluir escucha, acompañamiento, derivación, coordinación con centros educativos y trabajo con familias, según las necesidades de cada caso. Para que el servicio tenga impacto real, la continuidad es tan importante como la cifra de usuarios: el valor está en que el joven no encuentre una respuesta aislada, sino una red de apoyo reconocible.',
      'El balance también invita a mirar al entorno del Valle de Ricote. Los municipios medianos y pequeños comparten retos parecidos: presión académica, uso intensivo de pantallas, dificultad para hablar de problemas emocionales, conflictos familiares o incertidumbre laboral. Una estructura local bien comunicada puede ayudar a reducir la distancia entre el problema y la ayuda.',
      'Para AS Noticias, esta será una línea de seguimiento relevante. Interesa saber cómo evoluciona el servicio, qué perfiles de demanda aparecen con más frecuencia, qué coordinación existe con colegios e institutos y si la experiencia de Archena puede servir de referencia para otros municipios cercanos.',
    ],
  },
  {
    slug: 'archena-refuerza-su-calendario-deportivo-con-el-campeonato-regional-de-media-maraton',
    title: 'Archena refuerza su calendario deportivo con el Campeonato Regional de Media Maratón',
    subtitle: 'La prueba consolida al municipio como una cita de referencia para corredores y clubes de la Región de Murcia.',
    summary: 'Archena presentó el Campeonato Regional de Media Maratón y avanza en su objetivo de convertir la carrera local en una cita destacada del calendario deportivo regional.',
    category: 'economia',
    tags: ['Archena', 'media maratón', 'deporte', 'Región de Murcia', 'agenda deportiva'],
    imageSourceUrl: 'https://www.murcia.com/noticias/fotos/05102025927503.jpg',
    image_alt: 'Corredores en una prueba popular',
    image_caption: 'Salida de carreras vinculadas a la Media Maratón de Archena. Foto: Murcia.com.',
    sourceName: 'Ayuntamiento de Archena',
    sourceUrl: 'https://www.archena.es/',
    published_at: '2026-08-23T09:00:00+02:00',
    isBreaking: false,
    content: [
      'Archena quiere ganar peso en el mapa deportivo regional con la presentación del Campeonato Regional de Media Maratón. El anuncio, publicado por el Ayuntamiento el 30 de julio de 2026, refuerza la aspiración de consolidar la carrera local como una de las citas señaladas para corredores, clubes y aficionados de la Región de Murcia.',
      'Una media maratón no es solo una prueba de resistencia. Para el municipio anfitrión supone una jornada de ocupación de calles, coordinación de seguridad, participación de voluntarios, llegada de visitantes y actividad para bares, comercios y alojamientos. Cuando una carrera se consolida, su impacto va más allá de la línea de salida.',
      'Archena cuenta con elementos que pueden ayudar a diferenciar la cita: una identidad local reconocible, un entorno vinculado al río Segura y al Valle de Ricote, y una tradición de vida en la calle que puede convertir la prueba en un acontecimiento ciudadano. La clave estará en que el corredor perciba organización, ambiente y recorrido atractivo.',
      'Para los clubes de la zona, el campeonato ofrece una oportunidad de competir cerca de casa y de visibilizar el trabajo de entrenamiento que se realiza durante todo el año. También puede servir como estímulo para corredores populares que buscan objetivos accesibles antes de dar el salto a carreras de mayor exigencia.',
      'El componente regional añade exigencia. Una cita de este tipo requiere planificación de tráfico, asistencia sanitaria, puntos de avituallamiento, comunicación previa y servicios claros para participantes y acompañantes. La calidad organizativa será determinante para que la prueba repita y crezca.',
      'El deporte popular se ha convertido en una herramienta de promoción territorial. Cada corredor que llega con familia o compañeros genera una pequeña visita al municipio, prueba la hostelería local y comparte una experiencia. Si Archena consigue cuidar esa experiencia, la media maratón puede convertirse en una pieza más de su agenda turística y deportiva.',
    ],
  },
  {
    slug: 'el-balneario-de-archena-prepara-una-nueva-piscina-de-bienestar-termal',
    title: 'El Balneario de Archena prepara una nueva piscina de bienestar termal',
    subtitle: 'La ampliación refuerza el turismo de salud como uno de los grandes activos económicos y de imagen del municipio.',
    summary: 'El Balneario de Archena prevé incorporar una nueva piscina de agua termal, una actuación que fortalece la oferta turística y de bienestar del municipio.',
    category: 'geopolitica',
    tags: ['Archena', 'Balneario de Archena', 'turismo', 'bienestar', 'Región de Murcia'],
    imageSourceUrl: 'https://www.allyouneedinmurcia.com/uploaded/img/Destinos/Archena/BALNEARIO-DE-ARCHENA.jpg',
    image_alt: 'Piscina de bienestar y turismo termal',
    image_caption: 'Entorno del Balneario de Archena. Foto: All You Need In Murcia.',
    sourceName: 'Ayuntamiento de Archena',
    sourceUrl: 'https://www.archena.es/ayuntamiento/empleo-publico/ep-2018/107-tu-ayuntamiento/alcaldia/5211-archena-amplia-su-oferta-turistica-y-termal-con-una-nueva-piscina-de-bienestar-en-el-balneario-local',
    published_at: '2026-08-23T08:30:00+02:00',
    isBreaking: false,
    content: [
      'El Balneario de Archena prepara la incorporación de una nueva piscina de agua termal orientada al bienestar, una ampliación que refuerza uno de los activos turísticos más reconocibles del municipio. La actuación fue presentada en una visita institucional en la que participaron responsables autonómicos y locales, según la información difundida por el Ayuntamiento.',
      'El turismo termal ocupa una posición singular en Archena. No se trata únicamente de visitantes que llegan a pasar unas horas en una instalación, sino de un ecosistema que proyecta la marca del municipio, sostiene empleo, genera consumo y conecta con una demanda creciente de salud, descanso y experiencias de proximidad.',
      'La nueva piscina prevista en el complejo amplía la oferta en un segmento competitivo. Cada mejora en servicios de bienestar ayuda a que el destino dialogue con públicos distintos: familias, parejas, personas mayores, deportistas en recuperación o viajeros que buscan escapadas de corta distancia dentro de la Región de Murcia y provincias próximas.',
      'Para el comercio local, el impacto del balneario no termina en sus instalaciones. El visitante que pernocta o alarga su estancia puede moverse por restaurantes, cafeterías, tiendas y recursos culturales. Por eso, las inversiones turísticas tienen una lectura municipal amplia: mejoran un equipamiento privado o concesionado, pero también pueden dinamizar el entorno.',
      'Archena tiene además un relato territorial muy claro alrededor del agua, el río Segura y la salud. Ese relato puede reforzarse si las nuevas actuaciones se acompañan de información accesible, señalización, conexión con rutas urbanas y propuestas que inviten al visitante a descubrir más lugares del municipio.',
      'La clave estará en convertir la ampliación en una oportunidad compartida. El turismo de bienestar funciona mejor cuando la experiencia está cuidada de principio a fin: reserva, llegada, movilidad, restauración, descanso, información y regreso. Ahí el Ayuntamiento, el sector turístico y el comercio local tienen margen para coordinarse.',
    ],
  },
  {
    slug: 'archena-encara-el-final-de-agosto-con-agenda-local-de-deporte-servicios-y-turismo',
    title: 'Archena encara el final de agosto con agenda local de deporte, servicios y turismo',
    subtitle: 'Las últimas actualizaciones municipales dibujan un cierre de verano marcado por actividad pública y movimiento en la comarca.',
    summary: 'La actualidad reciente de Archena reúne deporte, servicios a jóvenes, turismo termal y mejoras municipales en un tramo final de agosto con impacto directo en vecinos y visitantes.',
    category: 'mercados',
    tags: ['Archena', 'Valle de Ricote', 'Murcia', 'agenda local', 'actualidad'],
    imageSourceUrl: 'https://martescasiviernes.es/wp-content/uploads/2022/01/Blanca-2-scaled.jpg',
    image_alt: 'Calles y vida local en una ciudad mediterránea',
    image_caption: 'Paisaje del Valle de Ricote junto al río Segura. Foto: Hoy es martes, casi viernes.',
    sourceName: 'Ayuntamiento de Archena, Murcia.com y La 7',
    sourceUrl: 'https://www.murcia.com/archena/noticias/2026/agosto/',
    published_at: '2026-08-23T08:00:00+02:00',
    isBreaking: false,
    content: [
      'Archena llega al tramo final de agosto con varias líneas de actualidad que ayudan a leer el momento del municipio: mejoras en instalaciones públicas, actividad deportiva, turismo termal, atención a jóvenes y seguimiento informativo de la comarca. Para un portal local, esa combinación es especialmente relevante porque muestra cómo la vida municipal se reparte entre servicios, ocio, economía y convivencia.',
      'En las últimas semanas, el Ayuntamiento ha difundido actuaciones como la renovación de la iluminación LED del campo de fútbol municipal, el balance del Servicio de Apoyo Psicosocial para jóvenes y la presentación del Campeonato Regional de Media Maratón. Son noticias distintas, pero juntas explican una agenda local centrada en equipamientos, salud comunitaria y deporte.',
      'Murcia.com también recoge en su hemeroteca de agosto asuntos vinculados a Archena, entre ellos la atención a 675 jóvenes, la presencia del deportista Antonio Pinto en el Mundial Junior de Kickboxing de Italia y la consolidación del municipio como destino turístico valorado dentro de la Región. Ese conjunto confirma que Archena genera actualidad más allá de la estricta comunicación municipal.',
      'La 7, por su parte, mantiene una etiqueta específica de Archena con temas de sucesos, actualidad regional, medio ambiente y noticias de seguimiento comarcal. Para AS Noticias, este tipo de fuentes funciona como radar complementario: permite detectar cuándo un asunto local salta a medios regionales y merece una cobertura propia con contexto para los vecinos.',
      'El reto editorial está en separar lo urgente de lo importante. No toda mención a Archena debe convertirse en noticia principal, pero sí conviene vigilar patrones: inversiones públicas, cortes de tráfico, actividad policial, agenda cultural, eventos deportivos, cambios en servicios, avisos meteorológicos y movimientos comerciales. Ahí el radar automatizado del portal tendrá una función práctica.',
      'La cobertura local gana valor cuando ordena información dispersa. Un vecino puede ver una publicación del Ayuntamiento, una nota en un medio regional y un comentario en redes sociales, pero necesita una pieza clara que explique qué ha pasado, a quién afecta, cuándo ocurre y dónde consultar la fuente original. Esa será la línea de trabajo de AS Noticias.',
    ],
  },
];

for (const post of posts) {
  const imageUrl = await makeCover(post);
  const { sourceName, sourceUrl, isBreaking, imageSourceUrl, ...record } = post;
  const payload = {
    ...record,
    image_url: imageUrl,
    author_name: 'Redacción',
    author_id: null,
    source_kind: 'manual',
    status: 'published',
    is_breaking: Boolean(isBreaking),
    is_featured: true,
    deleted_at: null,
    editorial_meta: {
      primarySource: sourceName,
      primaryUrl: sourceUrl,
      consultedSources: [{ name: sourceName, url: sourceUrl }],
      publicationDate: record.published_at.slice(0, 10),
      publicationTime: record.published_at.slice(11, 16),
      country: 'España',
      expectedImpact: 'Interés local para Archena, Valle de Ricote y Región de Murcia.',
      affectedMarkets: ['Archena', 'Valle de Ricote', 'Región de Murcia'],
      whyItMatters: 'Aporta contexto local y referencias para vecinos, comercios y visitantes.',
      impactLevel: 'Moderado',
      relevance: 'Alta',
      impactProbability: 'Alta',
      shortTerm: 'Información útil para seguimiento inmediato.',
      mediumTerm: 'Puede generar nuevas coberturas locales.',
      longTerm: 'Refuerza el archivo informativo del portal.',
    },
  };

  const { data: existing, error: existingError } = await supabase
    .from('posts')
    .select('id')
    .eq('slug', payload.slug)
    .maybeSingle();
  if (existingError) throw existingError;

  const result = existing?.id
    ? await supabase.from('posts').update(payload).eq('id', existing.id)
    : await supabase.from('posts').insert(payload);
  if (result.error) throw result.error;
}

console.log(`Seed AS Noticias: ${posts.length} noticias publicadas/actualizadas.`);
