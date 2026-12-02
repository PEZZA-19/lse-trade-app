import type { ReactNode } from 'react';
import { Pill, StaticRow } from '../../components/ui';
import { SYNC_STATE_LABEL, type SyncState } from '../../offline/overlay';

/**
 * Something added on this device with no signal (time, a material, a note): shown in its list
 * straight away, marked as waiting, until the outbox sends it. Not tappable until it has synced.
 */
export function PendingRow(props: {
  title: ReactNode;
  sub?: string;
  state: SyncState;
  meta?: ReactNode;
}) {
  return (
    <li data-testid="pending-row">
      <StaticRow>
        <span className="row__main">
          <span className="row__title">{props.title}</span>
          {props.sub && <span className="row__sub">{props.sub}</span>}
        </span>
        <span className="row__meta">
          {props.meta}
          {props.meta ? ' ' : null}
          <Pill tone={props.state === 'attention' ? 'red' : 'orange'}>
            <span aria-hidden>{props.state === 'attention' ? 'Needs you' : 'Waiting'}</span>
            <span className="visually-hidden">{SYNC_STATE_LABEL[props.state]}</span>
          </Pill>
        </span>
      </StaticRow>
    </li>
  );
}
