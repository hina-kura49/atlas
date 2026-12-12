import { z } from 'zod';

// アイコンの画像。SVG はスクリプトを含められるので受け付けず、ラスター画像の data URL だけにする
const IMAGE_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const imageSchema = z
  .string()
  .max(200_000, '画像が大きすぎます')
  .regex(IMAGE_PATTERN, '画像は PNG・JPEG・WebP にしてください')
  .nullable();

export const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
