import type {ContentWarningTag, LegalDocumentRecord} from '../types/escritosia';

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
          body:
            'Estos términos se rigen por las leyes de la República Argentina, incluyendo la Ley 24.240 de Defensa del Consumidor en lo que resulte pertinente, sus normas reglamentarias y futuras modificaciones. ' +
            LEGAL_FRAMEWORK_DISCLAIMER,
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
          body: 'Los manuscritos privados se almacenan en una bóveda local aislada por usuario en tu dispositivo (IndexedDB) y en espacios privados separados con control de permisos verificado en cada operación. Las contraseñas nunca se guardan en texto plano ni se exponen claves secretas en el navegador.',
        },
        {
          heading: '4. Quién puede acceder a la información',
          body: 'Solo tú puedes acceder a tus borradores privados, carpetas y biblioteca personal. Los colaboradores autorizados acceden únicamente a los escritos donde los hayas invitado explícitamente. El equipo de moderación y administración accede solo a contenido denunciado, metadatos de seguridad y registros de auditoría estrictamente necesarios.',
        },
        {
          heading: '5. Qué información es pública y cuál es privada',
          body: 'Son privados por defecto: tu correo electrónico, tu contraseña, tus borradores sin publicar, tus carpetas, tus archivos subidos no publicados, tus bloqueos/silenciamientos y tus denuncias realizadas. Solo es visible para la comunidad lo que decidas publicar en el Muro, El Rincón o Explorar / Lecturas Públicas y los datos de perfil habilitados en tu configuración de privacidad.',
        },
        {
          heading: '6. Derechos de acceso, rectificación, actualización y supresión (Ley 25.326)',
          body: 'En cumplimiento de la Ley 25.326 de Protección de Datos Personales, puedes descargar una copia completa de tus datos en formato JSON desde Configuración > Privacidad y cuenta, o iniciar una solicitud formal de acceso, rectificación, actualización o supresión ante el panel de privacidad.',
        },
        {
          heading: '7. Eliminación de cuenta',
          body:
            'Al confirmar la eliminación definitiva de tu cuenta mediante tu contraseña, se eliminan tu perfil, tus borradores privados, tus carpetas, tus suscripciones push y tus publicaciones comunitarias activas, y se limpia tu bóveda local. ' +
            LEGAL_FRAMEWORK_DISCLAIMER,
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
      title: 'Reglas de contenido y clasificación por edad',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Diferenciación clara entre contenido permitido, contenido sensible con advertencia previa (ATP, 13+, 16+, 18+) y contenido prohibido.',
      sections: [
        {
          heading: '1. Contenido prohibido en toda circunstancia',
          body: 'Queda estrictamente prohibido publicar, distribuir o promover: material de explotación o abuso sexual infantil o representaciones sexualizadas de menores; grooming; amenazas reales, extorsión o acoso; difusión no consentida de imágenes íntimas o datos privados; suplantación de identidad; plagio; e incitación directa a delitos o violencia contra personas.',
        },
        {
          heading: '2. Contenido literario permitido',
          body: 'Están permitidos poemas, reflexiones, cartas, cuentos, novelas, ensayos, autobiografías y opiniones respetuosas. La moderación distingue entre la representación artística de una situación y su promoción o ejecución real.',
        },
        {
          heading: '3. Clasificación orientativa por edad y advertencias',
          body: 'Cada autor declara la clasificación orientativa de su obra (ATP, 13+, 16+, 18+) y marca las advertencias correspondientes. Esta guía orientativa protege a los lectores mediante carteles previos antes de abrir la obra.',
        },
      ],
    },
    {
      id: 'intellectual_property',
      title: 'Propiedad intelectual y derechos de autor (Ley 11.723)',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Titularidad plena de cada escritor sobre sus obras, licencia limitada de publicación y procedimiento ante plagio.',
      sections: [
        {
          heading: '1. Conservación integral de los derechos',
          body: 'El escritor conserva el 100% de los derechos morales y patrimoniales sobre sus obras. Publicar o guardar un escrito en ESCRITOSIA jamás implica ceder la titularidad de la obra a la plataforma.',
        },
        {
          heading: '2. Denuncias de plagio y uso no autorizado',
          body: 'Cualquier titular o representante puede reportar una publicación por plagio o uso no autorizado indicando la referencia a su obra original para su evaluación y retirada preventiva cuando corresponda.',
        },
      ],
    },
    {
      id: 'moderation',
      title: 'Política de denuncias, moderación y apelaciones',
      version: '1.0.0',
      effectiveDate,
      requiresReacceptance: false,
      summary:
        'Proceso de revisión humana, sanciones graduales, notificaciones obligatorias y derecho de apelación.',
      sections: [
        {
          heading: '1. Evaluación proporcional y transparencia',
          body: 'Toda medida se notifica indicando la norma incumplida, el contenido involucrado, el motivo y la vía de apelación correspondiente.',
        },
      ],
    },
  ];
}

export const SENSITIVE_CONTENT_WARNING_TAGS: ContentWarningTag[] = [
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
