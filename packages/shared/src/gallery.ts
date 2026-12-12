import type { AutomationAction, AutomationInput } from './automation.js';
import type { Lang } from './i18n.js';
import { STANDARD_OBJECTS } from './metadata.js';

// 世界中の人と自動化を分け合う「公開の一覧」。載せる中身は標準の種類と項目だけに限り、秘密は抜いてから載せる。

export type GalleryItem = {
  id: string;
  title: string;
  description: string;
  lang: Lang;
  input: AutomationInput;
  needsSetup: boolean;
  authorName: string;
  installCount: number;
  status: 'published' | 'hidden';
  mine: boolean;
  reportedByMe: boolean;
  createdAt: string;
  updatedAt: string;
};

export const GALLERY_HIDE_AFTER_REPORTS = 3;

const standardFields = new Map(STANDARD_OBJECTS.map((object) => [object.key, new Set(object.fields.map((field) => field.key))]));

// 標準でない種類・項目を使っていれば、その名前を返す（受け取った側のワークスペースに無いかもしれないため）
export const nonStandardKeys = (input: AutomationInput): string[] => {
  const found = new Set<string>();
  const object = (key: string) => {
    if (!standardFields.has(key)) found.add(key);
    return standardFields.get(key);
  };
  const field = (fields: Set<string> | undefined, key: string | undefined) => {
    if (key && fields && !fields.has(key)) found.add(key);
  };
  const trigger = input.trigger;
  const source = trigger.type === 'event' || trigger.type === 'manual' ? object(trigger.objectKey) : undefined;
  for (const condition of input.conditions) field(source, condition.field);
  for (const action of input.actions) {
    if (action.type === 'setField') field(source, action.field);
    if (action.type === 'createRecord') {
      const target = object(action.objectKey);
      field(target, action.linkField);
      for (const key of Object.keys(action.data)) field(target, key);
    }
  }
  return [...found];
};

// 送り先の URL には鍵が入っていることがあるので、載せる前に空にする。受け取った人が自分の URL を入れる。
export const stripSecrets = (input: AutomationInput): { input: AutomationInput; needsSetup: boolean } => {
  let needsSetup = false;
  const actions = input.actions.map((action): AutomationAction => {
    if (action.type !== 'webhook') return action;
    needsSetup = true;
    return { type: 'webhook', url: '' };
  });
  return { input: { ...input, enabled: false, actions }, needsSetup };
};
