const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`環境変数 ${name} がありません（.env.example を参照）`);
  return value;
};

export const env = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 4100),
  appUrl: required('APP_URL').replace(/\/$/, ''),
  storageDir: process.env.STORAGE_DIR ?? './storage',
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 512) * 1024 * 1024,
  production: process.env.PRODUCTION === 'true',
  // 公開の一覧を見張る人（隠す・戻す・消すができる）。カンマ区切りのメールアドレス
  galleryModerators: new Set((process.env.GALLERY_MODERATORS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean)),
};
