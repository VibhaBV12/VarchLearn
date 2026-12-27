import dns from 'dns';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { ENV } from '../src/config/env.js';
import { AiProviderService } from '../src/services/ai/aiProvider.service.js';

async function diagnose() {
  console.log('=== DIAGNOSTIC REPORT: GROQ API CONNECTIVITY & BACKEND SERVICE ===\n');

  console.log('1. Configuration Inspection:');
  console.log('   - AI_PROVIDER:', ENV.aiProvider);
  console.log('   - GROQ_MODEL:', ENV.groqModel);
  console.log('   - GROQ_API_KEY Configured:', Boolean(ENV.groqApiKey));
  console.log('   - GROQ_API_KEY Prefix:', ENV.groqApiKey ? ENV.groqApiKey.substring(0, 8) + '...' : 'none');
  console.log('   - Base URL Endpoint: https://api.groq.com/openai/v1/chat/completions');

  console.log('\n2. DNS Resolution Diagnostic (api.groq.com):');
  await new Promise<void>((resolve) => {
    dns.lookup('api.groq.com', { all: true }, (err, addresses) => {
      if (err) {
        console.error('   ❌ dns.lookup failed:', err.code, err.message);
      } else {
        console.log('   ✔ dns.lookup resolved addresses:', addresses);
      }
      resolve();
    });
  });

  console.log('\n3. Direct TCP Socket Connection Diagnostic (api.groq.com:443):');
  await new Promise<void>((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(5000);
    const start = Date.now();
    socket.connect(443, 'api.groq.com', () => {
      console.log(`   ✔ TCP connection succeeded in ${Date.now() - start}ms`);
      socket.destroy();
      resolve();
    });
    socket.on('error', (err) => {
      console.error('   ❌ TCP connection error:', err.message);
      resolve();
    });
    socket.on('timeout', () => {
      console.error('   ❌ TCP connection timed out after 5000ms');
      socket.destroy();
      resolve();
    });
  });

  console.log('\n4. Live Test of Existing Backend Service (AiProviderService.generateJson):');
  try {
    const testPrompt = 'Respond with JSON: {"status": "ok", "message": "Groq connectivity test succeeded"}';
    const result = await AiProviderService.generateJson<{ status: string; message: string }>(testPrompt, {
      useCache: false,
    });
    console.log('   ✔ Backend Groq call succeeded!');
    console.log('   - Model used:', result.model);
    console.log('   - Response data:', result.data);
    console.log('   - Cached:', result.isCached);
  } catch (err: any) {
    console.error('   ❌ Backend Groq call failed!');
    console.error('   - Status Code:', err.statusCode);
    console.error('   - Error Message:', err.message);
    console.error('   - Cause:', err.cause);
  }

  console.log('\n===================================================================');
}

diagnose();
