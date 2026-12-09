import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, type Schema } from '@google/genai';

const MODEL_CANDIDATES = ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

function resolveServerApiKey(): string {
  const direct = (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.VITE_API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    process.env.REACT_APP_GEMINI_API_KEY ||
    ''
  ).trim();
  if (direct) return direct;

  for (const [key, val] of Object.entries(process.env)) {
    const trimmedVal = (val ?? '').trim();
    if (!trimmedVal) continue;
    if (/^AIza[0-9A-Za-z_-]{30,}$/.test(trimmedVal)) {
      return trimmedVal;
    }
    if (/^(GEMINI|GOOGLE_API)/i.test(key.trim()) && trimmedVal.length > 15) {
      return trimmedVal;
    }
  }
  return '';
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveServerApiKey();

  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your project environment variables.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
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

async function generateStructuredJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
}): Promise<T> {
  const ai = getGeminiClient();
  let lastError: unknown;

  for (const model of MODEL_CANDIDATES) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const supportsThinkingLevel = model !== 'gemini-2.5-flash';
        const response = await ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
            ...(supportsThinkingLevel
              ? {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.LOW,
                  },
                }
              : {}),
          },
        });

        const rawText = (response.text ?? '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();
        if (!rawText) {
          throw new Error('Model returned an empty structured response.');
        }
        return JSON.parse(rawText) as T;
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        const shouldSwitchModel =
          /404|NOT_FOUND|no longer available|not found|exceeded your current quota|RESOURCE_EXHAUSTED/i.test(
            message
          );
        if (shouldSwitchModel) {
          break;
        }
        const isTransient =
          /429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|fetch failed/i.test(message);
        if (!isTransient || attempt === 1) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
      }
    }
  }

  throw lastError;
}

const app = express();
app.use(express.json({ limit: '512kb' }));

app.use((req: Request, _res: Response, next) => {
  if (
    req.url.startsWith('/gemini/') ||
    req.url === '/health' ||
    req.url.startsWith('/health?')
  ) {
    req.url = `/api${req.url}`;
  }
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, model: MODEL_CANDIDATES[0] });
});

app.post('/api/gemini/structured', async (req: Request, res: Response) => {
  try {
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : '';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const responseSchema = req.body?.responseSchema as Schema | undefined;

    if (!prompt || !responseSchema) {
      res.status(400).json({ error: 'prompt and responseSchema are required.' });
      return;
    }

    const data = await generateStructuredJson<unknown>({
      systemInstruction,
      prompt,
      responseSchema,
    });
    res.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected server error';
    res.status(500).json({ error: message });
  }
});

export default app;
