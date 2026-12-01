import type { TopicIndexService } from '../app/service';
import { GatewayAuthError } from '../ports/gateway';

/**
 * タスクのサービス（To Do・Google Tasks）の側で、つないだリストがなくなった（リストごと消された）。
 * 同意の問題と同じくデータソースを broken にして本人に伝えるが、その前にリストの写しを全部閉じる
 * （リストを消すとタスクも消えるので、消したタスクと同じ扱い。0039・0041）
 */
export class TaskListGone extends GatewayAuthError {
  constructor(message: string) {
    super(message);
    this.name = 'TaskListGone';
  }
}

/** リストがなくなったデータソースの、まだ閉じていない写しを閉じる（冪等。broken からの試し直しのたびに呼ばれても、閉じたものは変わらない） */
export async function closeGoneList(
  deps: { service: TopicIndexService; now(): string; log?(entry: Record<string, unknown>): void },
  dataSourceId: string,
  service: 'gtasks' | 'todo',
): Promise<void> {
  const closed = await deps.service.closeMirrorsOfDataSource(dataSourceId, 'todo', `${service}:list-gone:${deps.now()}`);
  if (closed > 0) deps.log?.({ msg: 'task_list_gone_closed', dataSourceId, closed });
}
