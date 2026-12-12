import { pickLang, translate, type Lang, type Vars } from '@bench/shared';
import type { FastifyRequest } from 'fastify';
import { EN } from './en.js';

// 画面は x-bench-lang で言語を送る。ないとき（MCP や Webhook）は Accept-Language を見る
export const requestLang = (request: FastifyRequest): Lang => {
  const header = request.headers['x-bench-lang'];
  return pickLang(typeof header === 'string' ? header : null, request.headers['accept-language']);
};

/** サーバーの日本語の文を、言語に合わせて訳す */
export const st = (lang: Lang, text: string, vars?: Vars): string => translate(EN, lang, text, vars);
