import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export function configuration() {
  const env = {};
  const candidates = [process.env.ENV_FILE, path.join(ROOT, '.env'), 'C:/AI AGENT/.env'].filter(Boolean);
  let keySource = 'not configured';
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      let value = m[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      if (!(m[1] in env)) env[m[1]] = value;
    }
    keySource = 'local environment file';
    if (env.LLM_API_KEY) break;
  }
  const key = process.env.LLM_API_KEY || env.LLM_API_KEY || '';
  return { key, keySource, model: process.env.LLM_MODEL || env.LLM_MODEL || 'openai/gpt-oss-120b', port: Number(process.env.PORT || env.PORT || 4173) };
}

export class AppError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
export const now = () => new Date().toISOString();
export const safeError = error => error instanceof AppError
  ? { code: error.code, message: error.message }
  : { code: 'SERVICE_UNAVAILABLE', message: 'This operation could not finish. Your saved records are preserved. Please retry.' };
