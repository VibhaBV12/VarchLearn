import { GeneratedAudioMeta } from '../../../../shared/types';
import { ENV } from '../../config/env';
import { MediaStorageService } from '../media/mediaStorage.service';

export interface SynthesizeSpeechInput {
  text: string;
  voice?: string;
  speed?: number;
  forceRefresh?: boolean;
}

export class AudioGenerationService {
  private static readonly GROQ_TERMS_URL =
    'https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english';

  public static estimateDurationSec(text: string, speed = 1.0): number {
    const words = String(text || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    const rate = Math.max(0.6, Math.min(1.6, speed || 1.0));
    return Math.max(3, Math.round((words / (2.4 * rate)) * 10) / 10);
  }

  private static sanitizeNarrationForTts(text: string): string {
    return String(text || '')
      .replace(/[`*_#]+/g, '')
      .replace(/CO₂|CO2/g, 'carbon dioxide')
      .replace(/O₂|O2/g, 'oxygen')
      .replace(/H₂O|H2O/g, 'water')
      .replace(/→/g, ' turns into ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1800);
  }

  /**
   * Generates or retrieves a cached neural TTS audio file (.wav/.mp3).
   * Primary: Groq Orpheus (`canopylabs/orpheus-v1-english`) using existing GROQ_API_KEY.
   * Secondary: OpenAI TTS (`tts-1`) if OPENAI_API_KEY is configured.
   * Fallback: Transparent `browser_tts_fallback` metadata (never crashes or blocks quiz creation).
   */
  public static async synthesizeSpeech(
    input: SynthesizeSpeechInput,
    options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
  ): Promise<GeneratedAudioMeta> {
    const cleanText = this.sanitizeNarrationForTts(input.text);
    const voice = (input.voice || ENV.groqTtsVoice || 'autumn').trim();
    const durationSec = this.estimateDurationSec(cleanText, input.speed || 1.0);

    if (!cleanText) {
      return {
        provider: 'browser_tts_fallback',
        model: 'none',
        voice,
        durationSec: 0,
        byteSize: 0,
        sha256: '',
        cached: false,
        fallbackReason: 'Empty narration text.',
      };
    }

    const fetchFn = options?.fetchImpl || fetch;
    const timeoutMs = options?.timeoutMs || 20000;
    const model = ENV.groqTtsModel;
    const keyHash = MediaStorageService.computeKeyHash([
      'groq_orpheus',
      model,
      voice,
      cleanText,
    ]);

    // 1. Check disk cache first (zero API cost on replays / regenerations)
    if (!input.forceRefresh) {
      const cachedWav = MediaStorageService.findCachedByKey('audio', keyHash, '.wav');
      if (cachedWav) {
        return {
          audioUrl: cachedWav.publicUrl,
          provider: 'groq_orpheus',
          model,
          voice,
          durationSec,
          byteSize: cachedWav.byteSize,
          sha256: cachedWav.sha256,
          cached: true,
        };
      }
      const openaiHash = MediaStorageService.computeKeyHash(['openai_tts', 'tts-1', 'nova', cleanText]);
      const cachedMp3 = MediaStorageService.findCachedByKey('audio', openaiHash, '.mp3');
      if (cachedMp3) {
        return {
          audioUrl: cachedMp3.publicUrl,
          provider: 'openai_tts',
          model: 'tts-1',
          voice: 'nova',
          durationSec,
          byteSize: cachedMp3.byteSize,
          sha256: cachedMp3.sha256,
          cached: true,
        };
      }
    }

    if (!ENV.audioTtsEnabled) {
      return {
        provider: 'browser_tts_fallback',
        model: 'browser-speech-synthesis',
        voice,
        durationSec,
        byteSize: 0,
        sha256: '',
        cached: false,
        fallbackReason: 'AUDIO_TTS_ENABLED is false; using browser speech synthesis.',
      };
    }

    // 2. Try Groq Orpheus Neural TTS using existing GROQ_API_KEY
    let lastFallbackReason = 'No TTS provider configured.';
    if (ENV.groqApiKey) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn('https://api.groq.com/openai/v1/audio/speech', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ENV.groqApiKey}`,
          },
          body: JSON.stringify({
            model,
            input: cleanText,
            voice,
            response_format: 'wav',
          }),
          signal: controller.signal,
        });

        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const saved = MediaStorageService.saveBuffer('audio', buf, keyHash);
          return {
            audioUrl: saved.publicUrl,
            provider: 'groq_orpheus',
            model,
            voice,
            durationSec,
            byteSize: saved.byteSize,
            sha256: saved.sha256,
            cached: false,
          };
        }

        const errText = await res.text().catch(() => '');
        if (/model_terms_required|terms acceptance/i.test(errText)) {
          lastFallbackReason = `Groq Orpheus TTS requires one-time terms acceptance by the org admin at ${this.GROQ_TERMS_URL}. Browser speech synthesis is active until accepted.`;
        } else if (res.status === 429) {
          lastFallbackReason = 'Groq TTS rate limit reached; using browser speech synthesis fallback.';
        } else {
          lastFallbackReason = `Groq TTS returned HTTP ${res.status}; using browser speech synthesis fallback.`;
        }
      } catch (err: any) {
        lastFallbackReason =
          err?.name === 'AbortError'
            ? 'Groq TTS request timed out; using browser speech synthesis fallback.'
            : `Groq TTS unavailable (${err?.message || 'network error'}); using browser speech synthesis fallback.`;
      } finally {
        clearTimeout(timer);
      }
    }

    // 3. Optional secondary provider: OpenAI TTS if OPENAI_API_KEY is supplied
    if (ENV.openaiApiKey) {
      const openaiHash = MediaStorageService.computeKeyHash(['openai_tts', 'tts-1', 'nova', cleanText]);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ENV.openaiApiKey}`,
          },
          body: JSON.stringify({
            model: 'tts-1',
            voice: 'nova',
            input: cleanText,
            response_format: 'mp3',
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const saved = MediaStorageService.saveBuffer('audio', buf, openaiHash);
          return {
            audioUrl: saved.publicUrl,
            provider: 'openai_tts',
            model: 'tts-1',
            voice: 'nova',
            durationSec,
            byteSize: saved.byteSize,
            sha256: saved.sha256,
            cached: false,
          };
        }
      } catch {
        // Fall through transparently to browser fallback
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      provider: 'browser_tts_fallback',
      model: 'browser-speech-synthesis',
      voice,
      durationSec,
      byteSize: 0,
      sha256: '',
      cached: false,
      fallbackReason: lastFallbackReason,
    };
  }
}
