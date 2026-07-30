export interface GeneratedImage {
  buffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
  provider: string;
  model: string;
  providerAssetId?: string;
}

export interface ImageGenerationProvider {
  readonly name: string;
  isConfigured(): boolean;
  generateImage(input: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    idempotencyKey: string;
  }): Promise<GeneratedImage>;
}

export class ImageProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "rate_limit"
      | "policy"
      | "transient"
      | "config"
      | "timeout"
      | "unknown",
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ImageProviderError";
  }
}
