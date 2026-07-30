import sharp from "sharp";
import {
  ImageGenerationProvider,
  ImageProviderError,
  type GeneratedImage,
} from "@/lib/media/imageProvider";

/** Deterministic colored placeholder for local/dev/tests. */
export class MockImageProvider implements ImageGenerationProvider {
  readonly name = "mock";

  isConfigured(): boolean {
    return true;
  }

  async generateImage(input: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    idempotencyKey: string;
  }): Promise<GeneratedImage> {
    const hash = [...input.idempotencyKey].reduce(
      (acc, ch) => acc + ch.charCodeAt(0),
      0,
    );
    const r = 0 + (hash % 40);
    const g = 100 + (hash % 80);
    const b = 110 + (hash % 50);

    const svg = `
      <svg width="${input.width}" height="${input.height}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="rgb(${r},${g},${b})" />
            <stop offset="100%" stop-color="rgb(${r + 30},${g + 20},${b + 10})" />
          </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#g)" />
        <circle cx="50%" cy="45%" r="18%" fill="rgba(255,255,255,0.25)" />
      </svg>
    `;

    const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
    return {
      buffer,
      mimeType: "image/png",
      width: input.width,
      height: input.height,
      provider: this.name,
      model: "mock-svg",
      providerAssetId: input.idempotencyKey,
    };
  }
}

export class OpenAIImageProvider implements ImageGenerationProvider {
  readonly name = "openai";

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async generateImage(input: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    idempotencyKey: string;
  }): Promise<GeneratedImage> {
    if (!this.isConfigured()) {
      throw new ImageProviderError(
        "OPENAI_API_KEY is not configured",
        "config",
        false,
      );
    }

    const OpenAI = (await import("openai")).default;
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1";

    const size = pickOpenAISize(input.width, input.height);
    const prompt = input.negativePrompt
      ? `${input.prompt}\n\nAvoid: ${input.negativePrompt}`
      : input.prompt;

    try {
      const result = await client.images.generate({
        model,
        prompt,
        size,
        response_format: "b64_json",
      });

      const b64 = result.data?.[0]?.b64_json;
      if (!b64) {
        throw new ImageProviderError(
          "OpenAI returned no image data",
          "unknown",
          true,
        );
      }

      const raw = Buffer.from(b64, "base64");
      const resized = await sharp(raw)
        .resize(input.width, input.height, { fit: "cover" })
        .png()
        .toBuffer();

      return {
        buffer: resized,
        mimeType: "image/png",
        width: input.width,
        height: input.height,
        provider: this.name,
        model,
        providerAssetId: input.idempotencyKey,
      };
    } catch (error) {
      if (error instanceof ImageProviderError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const lower = message.toLowerCase();
      if (lower.includes("rate") || lower.includes("429")) {
        throw new ImageProviderError(message, "rate_limit", true);
      }
      if (lower.includes("safety") || lower.includes("policy")) {
        throw new ImageProviderError(message, "policy", false);
      }
      throw new ImageProviderError(message, "transient", true);
    }
  }
}

function pickOpenAISize(
  width: number,
  height: number,
): "1024x1024" | "1024x1536" | "1536x1024" {
  const ratio = width / height;
  if (ratio > 1.2) return "1536x1024";
  if (ratio < 0.85) return "1024x1536";
  return "1024x1024";
}

export function getImageGenerationProvider(): ImageGenerationProvider {
  const forced = process.env.IMAGE_GENERATION_PROVIDER;
  if (forced === "mock" || process.env.USE_MOCK_IMAGE_PROVIDER === "true") {
    return new MockImageProvider();
  }
  if (forced === "openai" || process.env.OPENAI_API_KEY) {
    const openai = new OpenAIImageProvider();
    if (openai.isConfigured()) return openai;
  }
  return new MockImageProvider();
}
