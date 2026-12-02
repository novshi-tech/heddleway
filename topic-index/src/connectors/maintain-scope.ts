import type { SourceState } from './graph/state';
import type { ConnectorStateStore } from '../store/connector-state';

/** 見回り（maintain）で手入れするデータソース。仕事に dataSourceId があればその 1 つだけ、なければ全部 */
export async function maintainSources(state: Pick<ConnectorStateStore, 'source' | 'sources'>, job: { dataSourceId?: string }): Promise<SourceState[]> {
  if (job.dataSourceId === undefined) return state.sources();
  const one = await state.source(job.dataSourceId);
  return one ? [one] : [];
}
