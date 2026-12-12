// 画面とサーバーで使う言葉の切り替え。
// 日本語の文をそのまま見出し語にし、英語の辞書を引く。日本語のときは何もしない。
// 文の中の差し込みは {name} の形で書き、vars で渡す。

export const LANGS = ['ja', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export type Dictionary = Record<string, string>;
export type Vars = Record<string, string | number>;

export const isLang = (value: unknown): value is Lang => value === 'ja' || value === 'en';

export const interpolate = (text: string, vars?: Vars): string =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole)) : text;

// 同じ日本語でも場面で英語が変わるときは、見出し語に「@@場面」を付ける（日本語では @@ 以降を出さない）
export const translate = (dictionary: Dictionary, lang: Lang, text: string, vars?: Vars): string => {
  const base = text.split('@@')[0]!;
  return interpolate(lang === 'en' ? (dictionary[text] ?? dictionary[base] ?? base) : base, vars);
};

// 受け取った Accept-Language などから、使える言語を選ぶ（分からなければ日本語）
export const pickLang = (...candidates: (string | null | undefined)[]): Lang => {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isLang(candidate)) return candidate;
    const first = candidate.split(',')[0]?.trim().slice(0, 2).toLowerCase();
    if (isLang(first)) return first;
  }
  return 'ja';
};

export const intlLocale = (lang: Lang): string => (lang === 'en' ? 'en-US' : 'ja-JP');
