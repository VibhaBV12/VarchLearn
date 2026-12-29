import { ENV } from '../../config/env';

export interface RasterImageRequest {
  prompt: string;
  aspectRatio?: '1:1' | '4:3' | '16:9';
  model?: string;
}

export interface RasterImageResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
  provider: 'gemini' | 'openai' | 'huggingface';
}

export interface ImageProviderAdapter {
  readonly name: 'gemini' | 'openai' | 'huggingface';
  isConfigured(): boolean;
  generateImage(req: RasterImageRequest, timeoutMs?: number): Promise<RasterImageResult>;
}

/**
 * Optional Google Gemini / Imagen adapter — activates only when GEMINI_API_KEY is set.
 */
export class GeminiImageProvider implements ImageProviderAdapter {
  public readonly name = 'gemini' as const;
  public isConfigured(): boolean {
    return Boolean(ENV.geminiApiKey);
  }
  public async generateImage(req: RasterImageRequest, timeoutMs = 30000): Promise<RasterImageResult> {
    if (!this.isConfigured()) {
      throw new Error('GEMINI_API_KEY is not configured in backend/.env.');
    }
    const model = req.model || ENV.imageModel || 'imagen-3.0-generate-002';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(ENV.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instances: [{ prompt: req.prompt }],
          parameters: { sampleCount: 1, aspectRatio: req.aspectRatio || '4:3' },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Gemini image API error (${res.status}): ${body.slice(0, 180)}`);
      }
      const data = (await res.json()) as any;
      const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
      if (!b64) {
        throw new Error('Gemini image API returned no image bytes.');
      }
      return {
        buffer: Buffer.from(b64, 'base64'),
        mimeType: data?.predictions?.[0]?.mimeType || 'image/png',
        model,
        provider: 'gemini',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Optional OpenAI Image adapter (`gpt-image-1`) — activates only when OPENAI_API_KEY is set.
 */
export class OpenAiImageProvider implements ImageProviderAdapter {
  public readonly name = 'openai' as const;
  public isConfigured(): boolean {
    return Boolean(ENV.openaiApiKey);
  }
  public async generateImage(req: RasterImageRequest, timeoutMs = 30000): Promise<RasterImageResult> {
    if (!this.isConfigured()) {
      throw new Error('OPENAI_API_KEY is not configured in backend/.env.');
    }
    const model = req.model || ENV.imageModel || 'gpt-image-1';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ENV.openaiApiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt: req.prompt,
          size: '1024x1024',
          response_format: 'b64_json',
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`OpenAI image API error (${res.status}): ${body.slice(0, 180)}`);
      }
      const data = (await res.json()) as any;
      const b64 = data?.data?.[0]?.b64_json;
      if (!b64) {
        throw new Error('OpenAI image API returned no image bytes.');
      }
      return {
        buffer: Buffer.from(b64, 'base64'),
        mimeType: 'image/png',
        model,
        provider: 'openai',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Optional Hugging Face Inference adapter — activates only when HF_API_TOKEN is set.
 */
export class HuggingFaceImageProvider implements ImageProviderAdapter {
  public readonly name = 'huggingface' as const;
  public isConfigured(): boolean {
    return Boolean(ENV.hfApiToken);
  }
  public async generateImage(req: RasterImageRequest, timeoutMs = 35000): Promise<RasterImageResult> {
    if (!this.isConfigured()) {
      throw new Error('HF_API_TOKEN is not configured in backend/.env.');
    }
    const model = req.model || ENV.imageModel || 'black-forest-labs/FLUX.1-schnell';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ENV.hfApiToken}`,
        },
        body: JSON.stringify({ inputs: req.prompt }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Hugging Face image API error (${res.status}): ${body.slice(0, 180)}`);
      }
      return {
        buffer: Buffer.from(await res.arrayBuffer()),
        mimeType: res.headers.get('content-type') || 'image/png',
        model,
        provider: 'huggingface',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function resolveRasterImageProvider(): ImageProviderAdapter | null {
  const pref = ENV.imageProvider;
  const adapters: Record<string, ImageProviderAdapter> = {
    gemini: new GeminiImageProvider(),
    openai: new OpenAiImageProvider(),
    huggingface: new HuggingFaceImageProvider(),
  };
  if (pref !== 'svg' && adapters[pref]?.isConfigured()) {
    return adapters[pref];
  }
  return null;
}
