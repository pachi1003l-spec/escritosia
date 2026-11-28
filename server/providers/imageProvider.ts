import {GoogleGenAI} from '@google/genai';
import type {ArtisticStyle, AspectRatio, ImageProviderInfo} from '../../src/types/escritosia.ts';

export interface GenerateImageParams {
  prompt: string;
  style: ArtisticStyle;
  aspectRatio: AspectRatio;
  providerId: ImageProviderInfo['id'];
}

export interface GenerateImageResult {
  imageUrl: string;
  mimeType: string;
  providerId: ImageProviderInfo['id'];
  providerLabel: string;
  aiGenerated: true;
}

export interface ImageProviderAdapter {
  readonly id: ImageProviderInfo['id'];
  readonly name: string;
  readonly description: string;
  readonly requiresPaidKey: boolean;
  readonly creditCostPerImage: number;
  isConfigured(): boolean;
  generate(params: GenerateImageParams): Promise<GenerateImageResult>;
}

const STYLE_LABELS: Record<ArtisticStyle, string> = {
  libre: 'estilo editorial libre fiel a la descripción del autor',
  realista: 'fotorrealismo editorial con iluminación natural y textura orgánica',
  'ilustracion-digital': 'ilustración digital artística con pinceladas definidas y atmósfera literaria',
  acuarela: 'acuarela artesanal sobre papel de algodón con veladuras suaves',
  anime: 'ilustración anime cinematográfica con luz ambiental nostálgica',
  fantasia: 'arte fantástico evocador con riqueza simbólica y claroscuro',
  minimalista: 'composición minimalista geométrica y poética con amplio espacio negativo',
  vintage: 'grabado literario vintage de mitad del siglo XX con grano de papel envejecido',
  cinematografico: 'encuadre cinematográfico de 35 mm con profundidad de campo y contraste dramático',
  surrealista: 'surrealismo onírico con metáforas visuales sutiles',
  'arte-abstracto': 'arte abstracto expresionista centrado en ritmo, color y emoción',
};

const RATIO_DIMENSIONS: Record<AspectRatio, {width: number; height: number}> = {
  '1:1': {width: 800, height: 800},
  '3:4': {width: 720, height: 960},
  '4:3': {width: 960, height: 720},
  '16:9': {width: 1120, height: 630},
  '9:16': {width: 630, height: 1120},
};

const BLOCKED_SAFETY_PATTERNS = [
  /\b(csam|child\s*porn|menor(es)?\s*sex|pedofil)/i,
  /\b(terroris|bomba|explosiv|fabricar\s*arma|suicid|autolesi)/i,
  /\b(gore|decapit|tortura\s*expl[ií]cita|violencia\s*extrema)/i,
  /\b(deepfake\s*sexual|pornograf[ií]a|desnudo\s*expl[ií]cito)/i,
  /\b(discurso\s*de\s*odio|genocid)/i,
];

export function validatePromptSafety(prompt: string): {ok: true} | {ok: false; reason: string} {
  const cleaned = prompt.trim();
  if (cleaned.length < 4) {
    return {ok: false, reason: 'Describe la escena con al menos 4 caracteres.'};
  }
  if (cleaned.length > 900) {
    return {ok: false, reason: 'La descripción no puede superar los 900 caracteres.'};
  }
  for (const pattern of BLOCKED_SAFETY_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        ok: false,
        reason:
          'La solicitud infringe las políticas de seguridad de ESCRITOSIA. Evita contenido ilegal, violento o perjudicial.',
      };
    }
  }
  return {ok: true};
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'No hay una clave GEMINI_API_KEY configurada en el servidor. Configúrala en Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeSvgMarkup(rawSvg: string, width: number, height: number): string {
  const match = rawSvg.match(/<svg[\s\S]*?<\/svg>/i);
  let svg = match ? match[0] : '';
  if (!svg) {
    throw new Error('El modelo no devolvió una composición SVG válida.');
  }

  // Strip dangerous elements and inline event handlers
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/xlink:href\s*=\s*["']\s*(?!#)[^"']*["']/gi, '');

  // Ensure explicit viewBox and width/height
  if (!/viewBox=/i.test(svg)) {
    svg = svg.replace('<svg', `<svg viewBox="0 0 ${width} ${height}"`);
  }
  if (!/xmlns=/i.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  return svg;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Tiempo de espera agotado al generar la imagen. Inténtalo de nuevo.'));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class GeminiEditorialVectorProvider implements ImageProviderAdapter {
  readonly id = 'gemini-editorial-svg' as const;
  readonly name = 'Ilustración Editorial IA (Gemini 4 Hydrogen)';
  readonly description =
    'Genera ilustraciones artísticas vectoriales originales sin costo adicional de créditos pagos.';
  readonly requiresPaidKey = false;
  readonly creditCostPerImage = 1;

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  }

  async generate(params: GenerateImageParams): Promise<GenerateImageResult> {
    const ai = getGeminiClient();
    const dims = RATIO_DIMENSIONS[params.aspectRatio];
    const styleDesc = STYLE_LABELS[params.style] ?? STYLE_LABELS.libre;

    const systemPrompt = [
      'Eres un ilustrador editorial literario experto en composición SVG artística.',
      'Debes devolver ÚNICAMENTE código <svg ...>...</svg> válido, sin markdown, sin bloques ``` y sin explicaciones.',
      `Dimensiones exactas: viewBox="0 0 ${dims.width} ${dims.height}" width="${dims.width}" height="${dims.height}".`,
      'Usa múltiples capas, <defs> con gradientes lineales/radiales, filtros suaves de luz o grano de papel (<feTurbulence>), siluetas detalladas, arquitectura o naturaleza expresiva, y una paleta literaria refinada acorde al estilo pedido.',
      'No incluyas texto ni palabras dentro de la imagen salvo que la descripción lo pida explícitamente.',
      'No uses etiquetas <script>, <foreignObject>, ni enlaces externos.',
    ].join(' ');

    const userPrompt = `Crea una ilustración artística original para acompañar una obra literaria.\nDescripción: ${params.prompt}\nEstilo visual: ${styleDesc}\nProporción: ${params.aspectRatio} (${dims.width}x${dims.height}).`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
        },
      }),
      28000
    );

    const rawText = response.text ?? '';
    const cleanSvg = sanitizeSvgMarkup(rawText, dims.width, dims.height);
    const base64 = Buffer.from(cleanSvg, 'utf-8').toString('base64');

    return {
      imageUrl: `data:image/svg+xml;base64,${base64}`,
      mimeType: 'image/svg+xml',
      providerId: this.id,
      providerLabel: this.name,
      aiGenerated: true,
    };
  }
}

class GeminiRasterImageProvider implements ImageProviderAdapter {
  readonly id = 'gemini-flash-image' as const;
  readonly name = 'Generación Raster Gemini (Modelo pago)';
  readonly description =
    'Utiliza gemini-3.1-flash-lite-image para ilustraciones rasterizadas. Requiere clave API con facturación habilitada.';
  readonly requiresPaidKey = true;
  readonly creditCostPerImage = 2;

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  }

  async generate(params: GenerateImageParams): Promise<GenerateImageResult> {
    const ai = getGeminiClient();
    const styleDesc = STYLE_LABELS[params.style] ?? STYLE_LABELS.libre;
    const prompt = `${params.prompt}. Estilo artístico: ${styleDesc}. Calidad editorial literaria, sin marcas de agua ni texto superpuesto.`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [{text: prompt}],
        },
        config: {
          imageConfig: {
            aspectRatio: params.aspectRatio,
          },
        },
      }),
      28000
    );

    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType ?? 'image/png';
        return {
          imageUrl: `data:${mime};base64,${part.inlineData.data}`,
          mimeType: mime,
          providerId: this.id,
          providerLabel: this.name,
          aiGenerated: true,
        };
      }
    }

    throw new Error('El proveedor raster no devolvió datos de imagen.');
  }
}

class CompatibleHttpImageProvider implements ImageProviderAdapter {
  readonly id = 'compatible-http' as const;
  readonly name = 'Proveedor externo compatible (HTTP API)';
  readonly description =
    'Conecta cualquier API externa compatible configurada mediante IMAGE_API_URL e IMAGE_API_KEY en el servidor.';
  readonly requiresPaidKey = false;
  readonly creditCostPerImage = 1;

  isConfigured(): boolean {
    const rawUrl = process.env.IMAGE_API_URL?.trim();
    if (!rawUrl) return false;
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  async generate(params: GenerateImageParams): Promise<GenerateImageResult> {
    const endpoint = process.env.IMAGE_API_URL?.trim();
    const apiKey = process.env.IMAGE_API_KEY?.trim();
    if (!endpoint || !this.isConfigured()) {
      throw new Error(
        'Proveedor externo no configurado. Define IMAGE_API_URL (https://...) e IMAGE_API_KEY en las variables del servidor.'
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? {Authorization: `Bearer ${apiKey}`} : {}),
        },
        body: JSON.stringify({
          prompt: params.prompt,
          style: params.style,
          aspectRatio: params.aspectRatio,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Error del proveedor externo (${res.status}): ${errBody.slice(0, 180)}`);
      }
      const data = (await res.json()) as {imageUrl?: string; mimeType?: string};
      if (!data.imageUrl || !data.imageUrl.startsWith('data:image/')) {
        throw new Error('Respuesta inválida del proveedor externo.');
      }

      return {
        imageUrl: data.imageUrl,
        mimeType: data.mimeType ?? 'image/png',
        providerId: this.id,
        providerLabel: this.name,
        aiGenerated: true,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

const ADAPTERS: Record<ImageProviderInfo['id'], ImageProviderAdapter> = {
  'gemini-editorial-svg': new GeminiEditorialVectorProvider(),
  'gemini-flash-image': new GeminiRasterImageProvider(),
  'compatible-http': new CompatibleHttpImageProvider(),
};

export function getImageProvidersInfo(): ImageProviderInfo[] {
  return Object.values(ADAPTERS).map((adapter) => ({
    id: adapter.id,
    name: adapter.name,
    description: adapter.description,
    requiresPaidKey: adapter.requiresPaidKey,
    creditCostPerImage: adapter.creditCostPerImage,
    configured: adapter.isConfigured(),
  }));
}

export function getImageProviderAdapter(id: ImageProviderInfo['id']): ImageProviderAdapter {
  return ADAPTERS[id] ?? ADAPTERS['gemini-editorial-svg'];
}
