import type { SuggestionItem } from '../domain';
import { esc, formatWhen } from './now';

// エージェントの提案の画面（0056 の決定 3）。純関数（入力 → HTML の断片）。
// 承認・却下はフォームの POST（ゲートウェイが同じオリジンとサインインを確かめて userAction に渡す）。
// フォームには data-async を付け、ゲートウェイの pwa.js が画面を出し直さずに送る（押した行はすぐ消え、送信は裏で順に。
// ゲートウェイの docs/adr/0014）。スクリプトが動かなくても普通のフォームとして動く

export interface SuggestionsPageInput {
  base: string;
  /** 本人宛ての、決めていない提案 */
  open: SuggestionItem[];
  /** 承認済みで、まだ実行していないエージェントの作業 */
  accepted: SuggestionItem[];
  /** リストの名前（dataSourceId → 名前） */
  listNames: Record<string, string>;
  /** エージェントを開く URL の形（{prompt} に頼む文面が入る。ゲートウェイの設定。なければボタンを出さない） */
  agentLaunchUrl?: string;
  /** 直前の操作の結果（画面の上に一言出す） */
  notice?: string | null;
  now: string;
  timeZone?: string;
}

/** 承認したエージェントの作業を頼む文面（エージェントを問わない） */
export const RUN_ACCEPTED_PROMPT = 'トピック索引で承認した提案(エージェントの作業)を実行して';

/** 提案の中身の一言 */
export function actionLabel(s: SuggestionItem, titleOf: (threadId: string) => string | null): string {
  const a = s.action;
  switch (a.kind) {
    case 'dismiss':
      return '片付ける';
    case 'claim':
      return '担当する';
    case 'acknowledge':
      return '目を通した(アテンションを外す)';
    case 'link_same': {
      const other = titleOf(a.otherThreadId);
      return other ? `「${other}」と同じ話題にする` : '同じ話題にする';
    }
    case 'agent_task':
      return `エージェントの作業: ${a.summary}`;
  }
}

/** フォームで送る提案の値（トピックの ID と提案の ID。どちらも英数字と _ - だけ） */
export const itemValue = (s: Pick<SuggestionItem, 'threadId' | 'suggestionId'>) => `${s.threadId}|${s.suggestionId}`;

export function parseItemValue(v: string): { threadId: string; suggestionId: string } | null {
  const m = /^([A-Za-z0-9_-]{1,128})\|([A-Za-z0-9_-]{1,128})$/.exec(v);
  return m ? { threadId: m[1]!, suggestionId: m[2]! } : null;
}

export function renderSuggestions(input: SuggestionsPageInput): { title: string; body: string } {
  const timeZone = input.timeZone ?? 'Asia/Tokyo';
  const titles = new Map([...input.open, ...input.accepted].map((s) => [s.threadId, s.threadTitle]));
  const titleOf = (id: string) => titles.get(id) ?? null;
  const who = (s: SuggestionItem) => (s.author.kind === 'agent' ? `${s.author.name}(エージェント)` : '本人');
  const topic = (s: SuggestionItem) =>
    `<a href="${esc(`${input.base}/threads/${encodeURIComponent(s.threadId)}`)}">${esc(s.threadTitle)}</a> · ${esc(input.listNames[s.dataSourceId] ?? s.dataSourceId)}`;
  const parts = [
    `<a class="back" href="${esc(input.base)}">← 今やること</a>`,
    `<div class="now-head"><h1>エージェントからの提案</h1><span class="count" data-count-for="sg-open">${input.open.length}</span></div>`,
    '<p class="now-sub">承認すると、あなたの操作として索引に入ります。エージェントの作業は、承認したあとエージェントが実行します。</p>',
  ];
  if (input.notice) parts.push(`<p class="notice" role="status">${esc(input.notice)}</p>`);
  // 承認したエージェントの作業は上に出す。スクリプトなしで決めると画面を出し直して上に戻るので、実行のボタンがいつも最初に見える
  if (input.accepted.length > 0) {
    const launch = input.agentLaunchUrl ? input.agentLaunchUrl.replace('{prompt}', encodeURIComponent(RUN_ACCEPTED_PROMPT)) : null;
    parts.push(
      `<h2>承認したエージェントの作業 <span class="count" data-count-for="sg-accepted">${input.accepted.length}</span></h2>`,
      // 間違えて承認したものは、実行前なら取り消せる
      `<form method="post" action="${esc(`${input.base}/suggestions`)}" data-async><ul class="list" id="sg-accepted">${input.accepted
        .map(
          (s) =>
            `<li data-key="${esc(`accepted:${itemValue(s)}`)}"><div class="row-main"><p class="row-title">${esc(actionLabel(s, titleOf))}</p><p class="row-sub">${topic(s)}</p></div>` +
            `<div class="row-actions"><button class="quiet" name="one" value="${esc(`cancel|${itemValue(s)}`)}">承認を取り消す</button></div></li>`,
        )
        .join('\n')}</ul></form>`,
      launch ? `<p><a class="button" href="${esc(launch)}" rel="noopener noreferrer" target="_blank">エージェントで実行</a></p>` : '',
      input.open.length > 0 ? `<h2>決めていない提案 <span class="count" data-count-for="sg-open">${input.open.length}</span></h2>` : '',
    );
  }
  if (input.open.length > 0) {
    const rows = input.open
      .map(
        (s) =>
          `<li class="suggestion" data-key="${esc(`open:${itemValue(s)}`)}"><div class="row-main"><label class="row-title check-title"><input type="checkbox" name="item" value="${esc(itemValue(s))}"><span>${esc(actionLabel(s, titleOf))}</span></label>` +
          `<p class="row-sub">${topic(s)}</p>` +
          `<p class="row-sub">${esc(s.reason)} · ${esc(who(s))} · ${esc(formatWhen(s.at, input.now, timeZone) ?? s.at)}</p>` +
          (s.action.kind === 'agent_task' && s.action.detail ? `<details class="entry-more"><summary>中身を見る</summary><div class="entry-body">${esc(s.action.detail)}</div></details>` : '') +
          `</div><div class="row-actions"><button name="one" value="${esc(`accepted|${itemValue(s)}`)}">承認</button><button class="quiet" name="one" value="${esc(`declined|${itemValue(s)}`)}">却下</button></div></li>`,
      )
      .join('\n');
    // まとめての操作は画面の下に留める（長い一覧でもスクロールせずに押せる）
    parts.push(
      `<form method="post" action="${esc(`${input.base}/suggestions`)}" data-async><ul class="list" id="sg-open">${rows}</ul>` +
        `<div class="row-actions bulk-actions bulk-sticky"><button name="decision" value="accepted">選んだものを承認</button><button class="quiet" name="decision" value="declined">選んだものを却下</button></div></form>`,
    );
  } else {
    parts.push('<p class="sec-empty">決めていない提案はありません。</p>');
  }
  return { title: 'エージェントからの提案', body: `<div class="now">${parts.filter(Boolean).join('\n')}</div>` };
}
