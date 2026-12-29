import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Look for .env in current directory, backend root, or project root
const candidatePaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'backend/.env'),
  path.resolve(process.cwd(), 'VarchLearn/backend/.env'),
  path.resolve(__dirname, '../../.env'),
];

for (const p of candidatePaths) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

let _groqApiKey: string | undefined = undefined;
let _aiProvider: string | undefined = undefined;

export const ENV = {
  get port() { return Number(process.env.PORT || 4000); },
  get nodeEnv() { return process.env.NODE_ENV || 'development'; },
  get databaseUrl() { return process.env.DATABASE_URL || ''; },
  get jwtSecret() { return process.env.JWT_SECRET || 'varchlearn-dev-jwt-secret-change-in-production'; },
  get jwtExpiresIn() { return process.env.JWT_EXPIRES_IN || '7d'; },
  get corsOrigins() {
    return (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174,http://localhost:8081')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  },
  get aiProvider() { return _aiProvider !== undefined ? _aiProvider : (process.env.AI_PROVIDER || 'groq').toLowerCase(); },
  set aiProvider(v: string) { _aiProvider = v.toLowerCase(); },
  get groqApiKey() { return _groqApiKey !== undefined ? _groqApiKey : (process.env.GROQ_API_KEY || ''); },
  set groqApiKey(v: string) { _groqApiKey = v; },
  get groqModel() { return process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'; },
  get uploadDir() { return process.env.UPLOAD_DIR || './uploads'; },
  get maxPdfSizeMb() { return Number(process.env.MAX_PDF_SIZE_MB || 20); },
  get ollamaBaseUrl() { return (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/+$/, ''); },
  get ollamaEmbedModel() { return process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text'; },
  get ragEnabled() { return (process.env.RAG_ENABLED || 'false').toLowerCase() === 'true'; },
  get ragTopK() {
    const parsed = Number(process.env.RAG_TOP_K || 5);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 5;
  },
  // Multimodal Audio (Groq Orpheus Neural TTS) & Visual Image Provider settings
  get audioTtsEnabled() { return (process.env.AUDIO_TTS_ENABLED || 'true').toLowerCase() !== 'false'; },
  get groqTtsModel() { return process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english'; },
  get groqTtsVoice() { return process.env.GROQ_TTS_VOICE || 'autumn'; },
  get audioStorageDir() { return process.env.AUDIO_STORAGE_DIR || './uploads/generated-audio'; },
  get aiImageGenerationEnabled() { return (process.env.AI_IMAGE_GENERATION_ENABLED ?? 'true').toLowerCase() !== 'false'; },
  get imageProvider() { return (process.env.IMAGE_PROVIDER || 'svg').toLowerCase(); },
  get geminiApiKey() { return process.env.GEMINI_API_KEY || ''; },
  get openaiApiKey() { return process.env.OPENAI_API_KEY || ''; },
  get hfApiToken() { return process.env.HF_API_TOKEN || ''; },
  get imageModel() { return process.env.IMAGE_MODEL || ''; },
  get imageStorageDir() { return process.env.IMAGE_STORAGE_DIR || './uploads/generated-visuals'; },
  get mediaMaxFileBytes() {
    const parsed = Number(process.env.MEDIA_MAX_FILE_BYTES || 8388608);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 8388608;
  },
};
