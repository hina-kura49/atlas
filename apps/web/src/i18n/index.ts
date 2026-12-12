import { intlLocale, pickLang, translate, type Dictionary, type Lang, type Vars } from '@bench/shared';

// 英語の辞書は画面ごとのファイルに分けて置き、ここでまとめる（en/*.ts は Dictionary を default で出す）
const modules = import.meta.glob<{ default: Dictionary }>('./en/*.ts', { eager: true });
const EN: Dictionary = Object.assign({}, ...Object.values(modules).map((module) => module.default));

const STORAGE_KEY = 'bench.lang';

let current: Lang = pickLang(localStorage.getItem(STORAGE_KEY), navigator.language);

export const getLang = (): Lang => current;

// 言語を変えたら、画面をまるごと描き直す（main.tsx が key に使う）
const listeners = new Set<(lang: Lang) => void>();
export const setLang = (lang: Lang): void => {
  current = lang;
  localStorage.setItem(STORAGE_KEY, lang);
  document.documentElement.lang = lang;
  listeners.forEach((listener) => listener(lang));
};
export const onLangChange = (listener: (lang: Lang) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
document.documentElement.lang = current;

/** 日本語の文を、いまの言語にする。差し込みは {name} と vars で */
export const t = (text: string, vars?: Vars): string => translate(EN, current, text, vars);

/** 日付・数の書式に使う */
export const locale = (): string => intlLocale(current);
