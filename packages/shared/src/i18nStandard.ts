import type { Dictionary, Lang } from './i18n.js';
import type { ObjectDefinition } from './metadata.js';

// 標準のオブジェクト・項目・選択肢の名前の英語。
// 名前を変えていない（日本語の既定のまま）ものだけを、選んだ言語で出す。
export const STANDARD_EN: Dictionary = {
  案件: 'Engagements',
  対象機器: 'Devices',
  所見: 'Findings',
  作業: 'Tasks',
  案件名: 'Name',
  状態: 'Status',
  提案: 'Proposal',
  診断中: 'Testing',
  報告書作成: 'Reporting',
  完了: 'Done',
  依頼元: 'Client',
  担当: 'Owner',
  開始日: 'Start date',
  終了日: 'End date',
  '範囲・前提': 'Scope',
  名前: 'Name',
  種類: 'Kind',
  メーカー: 'Vendor',
  型番: 'Model',
  ファームウェアの版: 'Firmware version',
  '口・通信': 'Interfaces',
  メモ: 'Notes',
  題名: 'Title',
  未確認: 'Untriaged',
  再現済み: 'Reproduced',
  報告済み: 'Reported',
  修正済み: 'Fixed',
  対象外: "Won't fix",
  深刻度: 'Severity',
  攻撃面: 'Attack surface',
  'CVSS ベクトル': 'CVSS vector',
  開示: 'Disclosure',
  未連絡: 'Not contacted',
  連絡済み: 'Contacted',
  調整中: 'Coordinating',
  公開済み: 'Published',
  内容: 'Description',
  再現手順: 'Steps to reproduce',
  対策: 'Remediation',
  バックログ: 'Backlog',
  未着手: 'Todo',
  進行中: 'In progress',
  確認待ち: 'In review',
  優先度: 'Priority',
  期限: 'Due date',
  緊急: 'Urgent',
  高: 'High',
  中: 'Medium',
  低: 'Low',
  なし: 'None',
  ルーター: 'Router',
  'IP カメラ': 'IP camera',
  スマートロック: 'Smart lock',
  スマートスピーカー: 'Smart speaker',
  '車載 ECU': 'Automotive ECU',
  'EV 充電器': 'EV charger',
  ドローン: 'Drone',
  産業ロボット: 'Industrial robot',
  医療機器: 'Medical device',
  ウェアラブル: 'Wearable',
  スマートフォン: 'Smartphone',
  その他の基板: 'Other board',
  デバッグ端子: 'Debug ports',
  ブートチェーン: 'Boot chain',
  ファームウェア: 'Firmware',
  ストレージ: 'Storage',
  ネットワーク: 'Network',
  無線: 'Wireless',
  'Web 管理画面': 'Web admin',
  クラウド連携: 'Cloud',
  モバイルアプリ: 'Mobile app',
  '物理・サイドチャネル': 'Physical / side channel',
  '暗号・鍵管理': 'Crypto / keys',
};

// 単数形が複数形と違うもの
const SINGULAR_EN: Dictionary = { 案件: 'Engagement', 対象機器: 'Device', 所見: 'Finding', 作業: 'Task' };

const en = (label: string, dictionary: Dictionary = STANDARD_EN) => dictionary[label] ?? label;

export const localizeObjects = (objects: ObjectDefinition[], lang: Lang): ObjectDefinition[] => {
  if (lang === 'ja') return objects;
  return objects.map((object) => ({
    ...object,
    labelSingular: object.isStandard ? en(object.labelSingular, SINGULAR_EN) : object.labelSingular,
    labelPlural: object.isStandard ? en(object.labelPlural) : object.labelPlural,
    fields: object.fields.map((field) => ({
      ...field,
      // 関係の項目（案件・所見など）は単数形で出す
      label: field.isStandard ? (field.type === 'relation' ? en(field.label, SINGULAR_EN) : en(field.label)) : field.label,
      config: field.config.options
        ? { ...field.config, options: field.config.options.map((option) => ({ ...option, label: field.isStandard ? en(option.label) : option.label })) }
        : field.config,
    })),
  }));
};
