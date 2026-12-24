import type { SuggestionItem } from '../domain';

// エージェントの提案（0056）の言い方。画面の JSON（ui.ts）と会話の中の画面（suggestions-app.ts）が使う

/** 承認したエージェントの作業を頼む文面（エージェントを問わない） */
export const RUN_ACCEPTED_PROMPT = 'トピック索引で承認した提案(エージェントの作業)を実行して';

/** 提案の中身の一言 */
export function actionLabel(s: SuggestionItem, titleOf: (threadId: string) => string | null): string {
  const a = s.action;
  switch (a.kind) {
    case 'dismiss':
      return '完了にする';
    case 'claim':
      return '担当する';
    case 'acknowledge':
      return 'アテンションを解除';
    case 'link_same': {
      const other = titleOf(a.otherThreadId);
      return other ? `「${other}」と同じ話題にする` : '同じ話題にする';
    }
    case 'agent_task':
      return `エージェントの作業: ${a.summary}`;
  }
}
