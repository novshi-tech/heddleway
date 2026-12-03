import { RUN_ACCEPTED_PROMPT } from './suggestions-page';

// エージェントの会話の中に出す、提案の承認の画面（0056 の決定 3。MCP Apps のビュー）。
// ゲートウェイが MCP のツール 1 つと `ui://` のリソースとして出す（ゲートウェイの docs/adr/0012）。中身は PWA の提案の画面と同じで、
// 読み書きは同じ REST（GET /suggestions・POST /suggestions/resolve）をゲートウェイの api_get / api_request で呼ぶだけ。
// この画面にしかできない操作は作らない。スクリプトはこの文字列の中だけ（外のスクリプト・通信なし）。表示は DOM の textContent で組む

/** 画面がゲートウェイのツールに渡す、トピック索引の資格情報（サインイン中のユーザー） */
export const SUGGESTIONS_APP_CREDENTIAL = 'identity:topic-index';

const SCRIPT = String.raw`
(() => {
  const CREDENTIAL = ${JSON.stringify(SUGGESTIONS_APP_CREDENTIAL)};
  const RUN_PROMPT = ${JSON.stringify(RUN_ACCEPTED_PROMPT)};
  const app = document.getElementById('app');
  let nextId = 1;
  const pending = new Map();
  // rows: 画面に出す行。決めた行もその場に残す（消すと一覧が縮み、モバイルで押す位置のボタンが見えなくなる）。
  // 行の status は open / accepted / declined / skipped / failed / gone（ほかで決まった）
  let state = { rows: null, accepted: [], notice: null, busy: false };
  // 決めて一覧から消えたトピックの件名も、同じ話題の相手の名前に使う
  const titles = new Map();

  function send(msg) { window.parent.postMessage(msg, '*'); }
  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ jsonrpc: '2.0', id, method, params });
    });
  }
  function notify(method, params) { send({ jsonrpc: '2.0', method, params: params || {} }); }

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || msg.jsonrpc !== '2.0') return;
    if (msg.id !== undefined && !msg.method) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || 'error'));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'ui/notifications/tool-result') {
      const list = bodyOf(msg.params);
      if (Array.isArray(list) && state.rows === null) { merge(list); render(); }
    } else if (msg.method === 'ui/notifications/host-context-changed') {
      theme(msg.params);
    } else if (msg.id !== undefined && msg.method === 'ui/resource-teardown') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    }
  });

  function theme(ctx) {
    if (ctx && (ctx.theme === 'light' || ctx.theme === 'dark')) document.documentElement.dataset.theme = ctx.theme;
  }

  // ゲートウェイの api_get / api_request の結果（{status, body, ...} の JSON）から本文を取り出す
  function bodyOf(result) {
    if (!result) return null;
    let out = result.structuredContent;
    if (!out && Array.isArray(result.content) && result.content[0] && typeof result.content[0].text === 'string') {
      try { out = JSON.parse(result.content[0].text); } catch { return null; }
    }
    if (!out || result.isError || (typeof out.status === 'number' && out.status >= 400)) return null;
    return out.body;
  }
  function errorOf(result) {
    if (!result) return '応答がありません';
    const t = Array.isArray(result.content) && result.content[0] ? result.content[0].text : '';
    try {
      const o = JSON.parse(t);
      if (o && o.body && o.body.error) return String(o.body.error);
      if (o && o.status) return 'HTTP ' + o.status;
    } catch {}
    return t || 'エラー';
  }

  async function call(name, args) {
    const result = await request('tools/call', { name, arguments: args });
    const body = bodyOf(result);
    if (body === null || body === undefined) throw new Error(errorOf(result));
    return body;
  }
  // 作業の中身（detail）が長いと既定の上限で切られるので、上限いっぱいで読む
  const get = async (status) => {
    const body = await call('api_get', { credential_id: CREDENTIAL, path: '/suggestions', query: { status }, max_chars: 100000 });
    if (!Array.isArray(body)) throw new Error('一覧が大きすぎて読めませんでした。ブラウザの提案の画面で決めてください');
    return body;
  };

  // 読み直した決めていない提案を、今の行に合わせる。行の順番は変えず、新しい提案は後ろに足す
  function merge(open) {
    const byId = new Map(open.map((s) => [s.suggestionId, s]));
    const rows = (state.rows || []).map((r) => {
      const fresh = byId.get(r.s.suggestionId);
      if (fresh) { byId.delete(r.s.suggestionId); return { s: fresh, status: 'open' }; }
      return r.status === 'open' ? { s: r.s, status: 'gone' } : r;
    });
    for (const s of byId.values()) rows.push({ s, status: 'open' });
    state.rows = rows;
  }

  async function refresh() {
    try {
      const [open, accepted] = await Promise.all([get('open'), get('accepted')]);
      merge(open);
      state.accepted = accepted.filter((s) => s.action && s.action.kind === 'agent_task');
    } catch (err) {
      state.notice = '読み込めませんでした: ' + err.message;
      if (state.rows === null) state.rows = [];
    }
    render();
  }

  async function resolve(items, decision) {
    if (items.length === 0) return;
    state.busy = true; render();
    try {
      const r = await call('api_request', {
        method: 'POST', credential_id: CREDENTIAL, path: '/suggestions/resolve',
        json: { items: items.map((s) => ({ thread_id: s.threadId, suggestion_id: s.suggestionId })), decision },
      });
      const outcomes = (r && r.outcomes) || [];
      const statusOf = new Map(outcomes.map((o) => [o.suggestionId, o.status]));
      for (const row of state.rows || []) if (statusOf.has(row.s.suggestionId)) row.status = statusOf.get(row.s.suggestionId);
      const n = (k) => outcomes.filter((o) => o.status === k).length;
      const failed = outcomes.filter((o) => o.status === 'failed');
      const parts = [];
      if (n('accepted')) parts.push(n('accepted') + ' 個を承認しました');
      if (n('declined')) parts.push(n('declined') + ' 個を却下しました');
      if (n('cancelled')) parts.push(n('cancelled') + ' 個の承認を取り消しました');
      if (n('skipped')) parts.push(n('skipped') + ' 個はもう決まっていました');
      if (failed.length) parts.push(failed.length + ' 個は今はできません(' + failed.map((f) => f.error).join(' / ') + ')');
      state.notice = parts.join('。');
      // エージェントにも結果を伝える（会話の文脈に入れるだけ。対応していないホストでは何もしない）
      request('ui/update-model-context', { content: [{ type: 'text', text: 'トピック索引の提案: ' + state.notice }] }).catch(() => {});
    } catch (err) {
      state.notice = '決められませんでした: ' + err.message;
    }
    state.busy = false;
    await refresh();
  }

  async function askToRun() {
    try {
      // 仕様の版で content の形（配列か 1 つか）が揺れているので、配列から試す
      const text = { type: 'text', text: RUN_PROMPT };
      await request('ui/message', { role: 'user', content: [text] }).catch(() => request('ui/message', { role: 'user', content: text }));
      state.notice = 'エージェントに実行を頼みました';
    } catch {
      state.notice = 'この画面からは頼めませんでした。「' + RUN_PROMPT + '」と送ってください';
    }
    render();
  }

  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') e.addEventListener('click', v);
      else if (k === 'text') e.textContent = v;
      else if (v !== false && v !== undefined && v !== null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children || []) if (c) e.append(c);
    return e;
  }

  function label(s, titles) {
    const a = s.action || {};
    switch (a.kind) {
      case 'dismiss': return '片付ける';
      case 'claim': return '担当する';
      case 'acknowledge': return '目を通した(アテンションを外す)';
      case 'link_same': return titles.has(a.otherThreadId) ? '「' + titles.get(a.otherThreadId) + '」と同じ話題にする' : '同じ話題にする';
      case 'agent_task': return 'エージェントの作業: ' + a.summary;
      default: return String(a.kind);
    }
  }
  const who = (s) => (s.author && s.author.kind === 'agent' ? s.author.name + '(エージェント)' : '本人');

  const DECIDED = { accepted: '承認済み', declined: '却下済み', cancelled: '承認を取り消しました', skipped: 'もう決まっていました', failed: '今はできません', gone: 'ほかで決まりました' };

  function runButton() {
    return el('button', { text: 'この会話で実行を頼む (' + state.accepted.length + ')', onclick: askToRun });
  }

  function render() {
    app.replaceChildren();
    const rows = state.rows;
    if (rows === null) { app.append(el('p', { class: 'hint', text: '読み込み中…' })); return; }
    for (const r of rows) titles.set(r.s.threadId, r.s.threadTitle);
    for (const s of state.accepted) titles.set(s.threadId, s.threadTitle);
    const open = rows.filter((r) => r.status === 'open');
    app.append(el('h1', {}, [document.createTextNode('エージェントからの提案 '), el('span', { class: 'count', text: String(open.length) })]));
    if (rows.length === 0) {
      app.append(el('p', { class: 'hint', text: '決めていない提案はありません。' }));
    } else {
      app.append(el('p', { class: 'hint', text: '承認すると、あなたの操作として索引に入ります。エージェントの作業は、承認したあとエージェントが実行します。' }));
      const checks = [];
      const ul = el('ul', { class: 'list' });
      for (const r of rows) {
        const s = r.s;
        const detail = s.action && s.action.kind === 'agent_task' && s.action.detail
          ? el('details', {}, [el('summary', { text: '中身を見る' }), el('pre', { text: s.action.detail })]) : null;
        if (r.status !== 'open') {
          // 決めた行は同じ高さのまま薄くして残す（一覧の長さを変えない）。ボタンの場所に結果を出す
          ul.append(el('li', { class: 'decided' }, [
            el('p', { class: 'title' }, [el('span', { text: label(s, titles) })]),
            el('p', { class: 'sub', text: s.threadTitle }),
            el('p', { class: 'sub', text: s.reason + ' · ' + who(s) }),
            detail,
            el('div', { class: 'actions' }, [el('span', { class: 'badge', text: DECIDED[r.status] || r.status })]),
          ]));
          continue;
        }
        const box = el('input', { type: 'checkbox', disabled: state.busy });
        checks.push([box, s]);
        ul.append(el('li', {}, [
          el('label', { class: 'title' }, [box, el('span', { text: label(s, titles) })]),
          el('p', { class: 'sub', text: s.threadTitle }),
          el('p', { class: 'sub', text: s.reason + ' · ' + who(s) }),
          detail,
          el('div', { class: 'actions' }, [
            el('button', { disabled: state.busy, text: '承認', onclick: () => resolve([s], 'accepted') }),
            el('button', { class: 'quiet', disabled: state.busy, text: '却下', onclick: () => resolve([s], 'declined') }),
          ]),
        ]));
      }
      app.append(ul);
      // 結果と実行を頼むボタンは、まとめての操作のすぐそば（押した指の位置）に出す
      const chosen = () => checks.filter(([b]) => b.checked).map(([, s]) => s);
      const bulk = el('div', { class: 'bulk' });
      if (state.notice) bulk.append(el('p', { class: 'notice', role: 'status', text: state.notice }));
      const buttons = [];
      if (open.length > 0) {
        buttons.push(
          el('button', { disabled: state.busy, text: 'すべて選ぶ', class: 'quiet', onclick: () => checks.forEach(([b]) => { b.checked = true; }) }),
          el('button', { disabled: state.busy, text: '選んだものを承認', onclick: () => resolve(chosen(), 'accepted') }),
          el('button', { class: 'quiet', disabled: state.busy, text: '選んだものを却下', onclick: () => resolve(chosen(), 'declined') }),
        );
      }
      if (state.accepted.length > 0) buttons.push(runButton());
      if (open.length === 0) bulk.append(el('p', { class: 'hint', text: '決めていない提案はありません。' }));
      if (buttons.length > 0) bulk.append(el('div', { class: 'actions' }, buttons));
      app.append(bulk);
    }
    if (rows.length === 0 && state.notice) app.append(el('p', { class: 'notice', role: 'status', text: state.notice }));
    if (state.accepted.length > 0) {
      app.append(el('h2', {}, [document.createTextNode('承認したエージェントの作業 '), el('span', { class: 'count', text: String(state.accepted.length) })]));
      // 間違えて承認したものは、実行前なら取り消せる
      app.append(el('ul', { class: 'list' }, state.accepted.map((s) => el('li', {}, [
        el('p', { class: 'title', text: label(s, titles) }),
        el('p', { class: 'sub', text: s.threadTitle }),
        el('div', { class: 'actions' }, [el('button', { class: 'quiet', disabled: state.busy, text: '承認を取り消す', onclick: () => resolve([s], 'cancel') })]),
      ]))));
      if (rows.length === 0) app.append(el('div', { class: 'actions' }, [runButton()]));
    }
  }

  new ResizeObserver(() => notify('ui/notifications/size-changed', { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight })).observe(document.documentElement);

  request('ui/initialize', { protocolVersion: '2026-01-26', appCapabilities: {}, appInfo: { name: 'heddleway-topic-index-suggestions', version: '1.0.0' }, clientInfo: { name: 'heddleway-topic-index-suggestions', version: '1.0.0' } })
    .then((r) => { theme(r && r.hostContext); })
    .catch(() => {})
    .then(() => { notify('ui/notifications/initialized'); render(); return refresh(); });
})();
`;

const STYLE = `
:root { color-scheme: light dark; --fg: #1f2328; --sub: #59636e; --bg: transparent; --line: #d1d9e0; --accent: #0969da; --accent-fg: #fff; --notice: #ddf4ff; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --fg: #e6edf3; --sub: #9198a1; --line: #3d444d; --accent: #4493f8; --accent-fg: #fff; --notice: #0c2d6b; } }
:root[data-theme="dark"] { --fg: #e6edf3; --sub: #9198a1; --line: #3d444d; --accent: #4493f8; --accent-fg: #fff; --notice: #0c2d6b; }
* { box-sizing: border-box; }
body { margin: 0; padding: 12px; font: 15px/1.5 system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; color: var(--fg); background: var(--bg); }
h1 { font-size: 17px; margin: 0 0 8px; } h2 { font-size: 15px; margin: 16px 0 8px; }
.count { color: var(--sub); font-weight: normal; }
.hint, .sub { color: var(--sub); font-size: 13px; margin: 2px 0; }
.notice { background: var(--notice); padding: 6px 10px; border-radius: 6px; margin: 8px 0; }
.list { list-style: none; padding: 0; margin: 0; }
.list li { border-top: 1px solid var(--line); padding: 10px 0; }
.title { display: flex; gap: 8px; align-items: flex-start; font-weight: 600; margin: 0; }
.title input { margin-top: 4px; width: 18px; height: 18px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.bulk { border-top: 1px solid var(--line); padding-top: 10px; }
.decided { opacity: .6; }
.badge { display: inline-flex; align-items: center; min-height: 40px; font-size: 13px; padding: 0 12px; border: 1px dashed var(--line); border-radius: 8px; color: var(--sub); }
button { font: inherit; padding: 8px 14px; min-height: 40px; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent); color: var(--accent-fg); cursor: pointer; }
button.quiet { background: transparent; color: var(--fg); border-color: var(--line); }
button:disabled { opacity: .5; cursor: default; }
details { margin: 4px 0; } summary { cursor: pointer; color: var(--sub); font-size: 13px; }
pre { white-space: pre-wrap; font: inherit; font-size: 13px; margin: 4px 0; padding: 8px; border: 1px solid var(--line); border-radius: 6px; }
`;

/** 提案の承認の画面（MCP Apps のビュー）の HTML。データは持たず、開いてからツールで読む */
export function suggestionsAppHtml(): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>エージェントからの提案</title><style>${STYLE}</style></head><body><main id="app"></main><script>${SCRIPT}</script></body></html>`;
}
