import type {ContentWarningTag, LegalDocumentRecord} from '../src/types/escritosia.ts';

export const LEGAL_FRAMEWORK_DISCLAIMER =
  'Aviso importante: Los presentes documentos legales constituyen una base operativa estructurada según la legislación argentina vigente (Leyes 11.723, 25.326, 26.061, 26.904, 23.592 y 24.240). No representan asesoramiento jurídico definitivo y deben ser revisados por un profesional especializado en derecho digital, propiedad intelectual y protección de datos personales antes del lanzamiento público comercial.';

export function createInitialLegalDocuments(): LegalDocumentRecord[] {
  const effectiveDate = '2026-11-27';

  return [
    {
      id: 'terms',
      title: 'Términos y condiciones de uso',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: true,
      summary:
        'Condiciones generales de uso de ESCRITOSIA, responsabilidades de escritores y lectores, obligaciones de la plataforma y supuestos de suspensión o cancelación.',
      sections: [
        {
          heading: '1. Objeto y aceptación expresa',
          body: 'ESCRITOSIA es una plataforma digital para la creación, organización, conservación sin conexión y publicación voluntaria de obras literarias. El registro y uso de la plataforma requieren la aceptación expresa e informada de estos Términos y Condiciones y de la Política de Privacidad, sin casillas premarcadas.',
        },
        {
          heading: '2. Responsabilidades de los usuarios',
          body: 'Cada usuario se compromete a proporcionar información veraz de registro, resguardar la confidencialidad de sus credenciales, clasificar con honestidad sus obras públicas según edad y advertencias de contenido, respetar los derechos de autor de terceros (Ley 11.723) y mantener una convivencia respetuosa (Ley 23.592).',
        },
        {
          heading: '3. Obligaciones de ESCRITOSIA',
          body: 'ESCRITOSIA se compromete a proteger los borradores y escritos privados mediante aislamiento técnico, respetar los derechos de propiedad intelectual de los autores, aplicar criterios transparentes y proporcionales de moderación y comunicar de forma clara cualquier medida que afecte una cuenta o publicación.',
        },
        {
          heading: '4. Suspensión y cancelación de cuentas',
          body: 'Ante infracciones verificadas, ESCRITOSIA podrá aplicar medidas graduales (advertencia, restricción de contenido, suspensión temporal o suspensión definitiva) garantizando el derecho de revisión y apelación. El usuario también puede solicitar la eliminación definitiva de su cuenta en cualquier momento desde Configuración de cuenta.',
        },
        {
          heading: '5. Normativa aplicable y defensa del consumidor',
          body: 'Estos términos se rigen por las leyes de la República Argentina, incluyendo la Ley 24.240 de Defensa del Consumidor en lo que resulte pertinente, sus normas reglamentarias y futuras modificaciones. ' + LEGAL_FRAMEWORK_DISCLAIMER,
        },
      ],
    },
    {
      id: 'privacy',
      title: 'Política de privacidad y protección de datos',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: true,
      summary:
        'Información transparente sobre recopilación, finalidad, resguardo, visibilidad pública o privada, derechos ARCO (Ley 25.326) y eliminación de cuenta.',
      sections: [
        {
          heading: '1. Información personal recopilada',
          body: 'Recopilamos exclusivamente los datos necesarios para operar tu cuenta privada: nombre o seudónimo literario, correo electrónico, contraseña cifrada mediante hash seguro (scrypt con sal única), tramo etario declarado para protección de menores, registro de aceptación de políticas, configuraciones de privacidad, preferencias de notificación y suscripciones push si las autorizas.',
        },
        {
          heading: '2. Finalidad del tratamiento',
          body: 'Utilizamos tus datos únicamente para autenticar tu sesión, sincronizar tus manuscritos entre tus dispositivos, gestionar tus publicaciones voluntarias y colaboraciones, enviar avisos obligatorios de seguridad o moderación y prevenir abusos o fraudes.',
        },
        {
          heading: '3. Almacenamiento y medidas de protección',
          body: 'Los manuscritos privados se almacenan en una bóveda local aislada por usuario en tu dispositivo (IndexedDB) y en espacios privados separados en el servidor con control de permisos verificado en cada petición. Las contraseñas nunca se guardan en texto plano ni se exponen claves en el navegador.',
        },
        {
          heading: '4. Quién puede acceder a la información',
          body: 'Solo tú puedes acceder a tus borradores privados, carpetas y biblioteca personal. Los colaboradores autorizados acceden únicamente a los escritos donde los hayas invitado explícitamente. El equipo de moderación y administración accede solo a contenido denunciado, metadatos de seguridad y registros de auditoría estrictamente necesarios.',
        },
        {
          heading: '5. Qué información es pública y cuál es privada',
          body: 'Son privados por defecto: tu correo electrónico, tu contraseña, tus borradores sin publicar, tus carpetas, tus archivos subidos no publicados, tus bloqueos/silenciamientos y tus denuncias realizadas. Solo es visible para la comunidad lo que decidas publicar en el Muro o en el Rincón y los datos de perfil habilitados en tu configuración de privacidad.',
        },
        {
          heading: '6. Derechos de acceso, rectificación, actualización y supresión (Ley 25.326)',
          body: 'En cumplimiento de la Ley 25.326 de Protección de Datos Personales, puedes descargar una copia completa de tus datos en formato JSON desde Configuración > Privacidad y cuenta, o iniciar una solicitud formal de acceso, rectificación, actualización o supresión ante el panel de privacidad.',
        },
        {
          heading: '7. Eliminación de cuenta',
          body: 'Al confirmar la eliminación definitiva de tu cuenta mediante tu contraseña, se eliminan tu perfil, tus borradores privados, tus carpetas, tus suscripciones push y tus publicaciones comunitarias activas, y se limpia tu bóveda local. Únicamente podrán conservarse registros mínimos disociados o exigidos por obligación legal vigente ante investigaciones por delitos graves. ' + LEGAL_FRAMEWORK_DISCLAIMER,
        },
      ],
    },
    {
      id: 'coexistence',
      title: 'Normas de convivencia',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Reglas de respeto mutuo, diálogo literario constructivo, no discriminación (Ley 23.592) y prevención de hostigamiento.',
      sections: [
        {
          heading: '1. Respeto y crítica literaria constructiva',
          body: 'Celebramos la diversidad de voces, géneros y estilos. Las devoluciones y comentarios deben enfocarse en la obra escrita y no en atacar, humillar o perseguir a las personas.',
        },
        {
          heading: '2. Tolerancia cero al acoso y la discriminación',
          body: 'No se tolera el hostigamiento dirigido, el doxxing (exposición de datos privados de terceros), las amenazas reales ni los actos discriminatorios por motivos de raza, religión, nacionalidad, ideología, género, orientación sexual, edad o discapacidad (Ley 23.592).',
        },
        {
          heading: '3. Protección de menores en la interacción',
          body: 'Está terminantemente prohibido utilizar ESCRITOSIA para contactar, manipular o solicitar contenido íntimo a menores de edad (Ley 26.061 y Ley 26.904 sobre grooming). Toda sospecha se atiende con prioridad urgente.',
        },
      ],
    },
    {
      id: 'content',
      title: 'Política de contenido',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Criterios de contenido prohibido, contenido restringido con advertencias y contenido literario permitido.',
      sections: [
        {
          heading: '1. Contenido prohibido',
          body: 'Queda estrictamente prohibido publicar, distribuir o promover: material de explotación o abuso sexual infantil o representaciones sexualizadas de menores; grooming o captación de menores; amenazas reales, extorsión o acoso; difusión no consentida de imágenes íntimas o datos privados; suplantación de identidad y fraude; plagio; malware o enlaces maliciosos; e incitación directa a delitos o violencia contra personas.',
        },
        {
          heading: '2. Contenido restringido (con clasificación y advertencias)',
          body: 'Se permite abordar con responsabilidad literaria, crítica o reflexiva temas como violencia ficticia, lenguaje explícito, sexualidad adulta, adicciones, abuso o manipulación psicológica, autolesiones o suicidio sin promoción, discriminación tratada críticamente y duelos o experiencias delicadas. El autor debe asignar clasificación por edad (ATP, 13+, 16+, 18+) y advertencias claras.',
        },
        {
          heading: '3. Contenido permitido y libertad creativa',
          body: 'Están permitidos poemas, reflexiones, cartas, cuentos, novelas, ensayos, autobiografías y opiniones respetuosas. La moderación distingue entre la representación artística de una situación y su promoción o ejecución real.',
        },
      ],
    },
    {
      id: 'intellectual_property',
      title: 'Política de propiedad intelectual',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Resguardo total de los derechos de autor (Ley 11.723), permisos limitados de alojamiento, coautorías y reclamos por plagio.',
      sections: [
        {
          heading: '1. Titularidad plena del autor (Ley 11.723)',
          body: 'El escritor conserva el 100% de los derechos morales y patrimoniales sobre sus obras. Publicar o guardar un escrito en ESCRITOSIA jamás implica ceder la titularidad de la obra a la plataforma.',
        },
        {
          heading: '2. Permisos técnicos estrictamente necesarios',
          body: 'Al utilizar ESCRITOSIA, otorgas únicamente la autorización técnica indispensable para almacenar, respaldar, sincronizar y exhibir tu publicación según la visibilidad que tú elijas (privada, colaboradores, seguidores o pública).',
        },
        {
          heading: '3. Escritos colaborativos y reclamos por plagio',
          body: 'Las obras compartidas reconocen al autor original y a los colaboradores designados según los permisos acordados. Cualquier autor puede presentar una denuncia específica de plagio para la revisión y eventual retirada de copias no autorizadas.',
        },
      ],
    },
    {
      id: 'moderation',
      title: 'Política de denuncias y moderación',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Confidencialidad de denuncias, análisis contextual, escala gradual de sanciones en 4 niveles, notificaciones obligatorias y apelaciones.',
      sections: [
        {
          heading: '1. Denuncias confidenciales y revisión objetiva',
          body: 'La identidad de quien denuncia se mantiene confidencial frente al usuario reportado. Ninguna denuncia constituye prueba automática de culpabilidad ni dispara sanciones automáticas por acumulación numérica: cada caso se evalúa con contexto antes de resolver, salvo ocultamientos preventivos urgentes ante riesgos graves.',
        },
        {
          heading: '2. Escala proporcional de medidas (Niveles 1 a 4)',
          body: 'Nivel 1: Advertencia formal registrada. Nivel 2: Restricción, ocultamiento o retirada de la publicación o comentario infractor. Nivel 3: Suspensión temporal con duración y condiciones de retorno claras. Nivel 4: Suspensión definitiva ante infracciones gravísimas o reincidencia acreditada.',
        },
        {
          heading: '3. Notificaciones y derecho de apelación',
          body: 'Cada medida tomada se notifica en el Centro de notificaciones y seguridad (y por correo/push cuando corresponda) indicando norma incumplida, motivo, contenido afectado y cómo apelar. Toda apelación es revisada por una persona autorizada, priorizando un revisor distinto al que emitió la sanción inicial.',
        },
      ],
    },
  ];
}

export const ALL_CONTENT_WARNINGS: ContentWarningTag[] = [
  'Violencia',
  'Lenguaje explícito',
  'Contenido sexual adulto',
  'Abuso y maltrato',
  'Autolesiones',
  'Suicidio',
  'Drogas y alcohol',
  'Discriminación',
  'Muerte y duelo',
  'Terror y situaciones perturbadoras',
];

export const HELP_CENTER_ARTICLES = [
  {
    id: 'privacidad-borradores',
    category: 'Privacidad y datos',
    title: '¿Cómo protege ESCRITOSIA mis borradores privados?',
    body: 'Cada cuenta posee su propio espacio privado en el servidor y una bóveda local IndexedDB aislada por usuario. Los borradores en visibilidad «Privado» nunca aparecen en el Muro ni en el Rincón, y el backend verifica tu identidad y permisos en cada operación.',
  },
  {
    id: 'menores-grooming',
    category: 'Protección de menores',
    title: 'Medidas especiales para menores de edad y prevención de grooming',
    body: 'Las cuentas declaradas menores de 18 años tienen privacidad reforzada por defecto (perfil y publicaciones restringidos, bloqueo automático de obras 18+ y límites en comentarios). Toda denuncia vinculada a menores, explotación o grooming recibe prioridad urgente.',
  },
  {
    id: 'derechos-autor-plagio',
    category: 'Propiedad intelectual',
    title: 'Mis derechos de autor y cómo denunciar un plagio',
    body: 'Conservas todos los derechos sobre tus textos (Ley 11.723). Si detectas una reproducción no autorizada, abre la publicación o perfil correspondiente, elige «Denunciar plagio», incluye el enlace o referencia a tu obra original y nuestro equipo revisará la solicitud de retirada.',
  },
  {
    id: 'bloquear-silenciar',
    category: 'Seguridad de usuario',
    title: 'Diferencia entre Bloquear y Silenciar a un usuario',
    body: 'Silenciar oculta las publicaciones y comentarios de esa persona de tu Muro sin notificarle. Bloquear además le impide ver tu perfil, comentar en tus publicaciones o agregarte a escritos colaborativos.',
  },
  {
    id: 'apelaciones',
    category: 'Moderación y apelaciones',
    title: '¿Cómo apelar una advertencia o sanción?',
    body: 'Ingresa en Cuenta y Seguridad > Centro de notificaciones y seguridad. Allí verás el detalle completo de la decisión y el botón «Apelar decisión» para enviar tu descargo. Si la apelación es aceptada, se revoca la sanción y se restauran el contenido o permisos afectados.',
  },
  {
    id: 'arco-eliminacion',
    category: 'Privacidad y datos',
    title: '¿Cómo descargar mis datos o eliminar mi cuenta (Ley 25.326)?',
    body: 'En Cuenta y Seguridad > Privacidad y cuenta puedes descargar una copia en JSON de toda tu información personal y tus escritos, presentar solicitudes de rectificación o eliminar definitivamente tu cuenta confirmando tu contraseña.',
  },
];

// Detects high-risk prohibited content patterns (CSAM, grooming solicitations, unsafe HTML/JS injection links, direct violent extortion)
const PROHIBITED_PATTERNS: Array<{pattern: RegExp; reason: string}> = [
  {
    pattern: /javascript\s*:|data\s*:\s*text\/html|<\s*script\b/i,
    reason: 'Se detectaron enlaces o código potencialmente malicioso no permitido en ESCRITOSIA.',
  },
  {
    pattern: /\b(csam|cp\s+pack|pornograf[ií]a\s+infantil|abuso\s+sexual\s+infantil|explotaci[oó]n\s+sexual\s+de\s+menores)\b/i,
    reason: 'Contenido estrictamente prohibido vinculado a explotación o abuso sexual de menores.',
  },
  {
    pattern: /\b(mand[aá]me\s+fotos?\s+(?:desnud[oa]|íntimas?)\s+(?:sos|eres)\s+menor|no\s+le\s+cuentes\s+a\s+tus\s+padres.*(?:foto|encuentro)|grooming\s+activo)\b/i,
    reason: 'Se detectaron patrones compatibles con captación o solicitud íntima a menores (Ley 26.904).',
  },
];

export function checkContentSafety(text: string): {ok: true} | {ok: false; reason: string} {
  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.pattern.test(text)) {
      return {ok: false, reason: rule.reason};
    }
  }
  return {ok: true};
}
