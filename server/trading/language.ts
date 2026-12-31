// Server-side mirror of the UI language list, used so AI outputs match the selected interface language.
// The UI sends its language code with analysis requests; the server keeps only the last one seen.
import type { Language } from './languageTypes.js';

const LANGUAGES: Language[] = [
  { code: 'en', aiName: 'English' },
  { code: 'es', aiName: 'Spanish' },
  { code: 'fr', aiName: 'French' },
  { code: 'de', aiName: 'German' },
  { code: 'pt', aiName: 'Portuguese' },
  { code: 'ru', aiName: 'Russian' },
  { code: 'ar', aiName: 'Arabic' },
  { code: 'hi', aiName: 'Hindi' },
  { code: 'bn', aiName: 'Bengali' },
  { code: 'zh', aiName: 'Simplified Chinese' },
  { code: 'ja', aiName: 'Japanese' },
  { code: 'ko', aiName: 'Korean' },
  { code: 'id', aiName: 'Indonesian' },
];

let current = 'en';

/** Remember the language the UI is using (called from the API with the client's `language` parameter). */
export function setLanguage(code: string | undefined | null): void {
  const c = String(code ?? '').toLowerCase().slice(0, 5);
  if (LANGUAGES.some((l) => l.code === c)) current = c;
}

export function getLanguage(): Language {
  return LANGUAGES.find((l) => l.code === current) ?? LANGUAGES[0];
}
