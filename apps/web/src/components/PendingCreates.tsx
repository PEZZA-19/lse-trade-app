import { Link } from 'react-router';
import { useSync } from '../offline';
import { formatDateTime } from '../screens/syncFormat';
import { ButtonRow, List, Pill, Section, StaticRow } from './ui';

type Kind = 'customer' | 'quote' | 'job';
const NOUN: Record<Kind, string> = { customer: 'customer', quote: 'quote', job: 'job' };

export const QUEUED_TOAST = (kind: Kind) =>
  `No signal: the ${NOUN[kind]} is saved on this phone and will be added when you’re back online.`;

/**
 * Customers, quotes and jobs created with no signal: saved on this device, made on the server when
 * the signal returns. They have no number or page yet, so they're listed here, honestly labelled,
 * rather than pretending to be real records.
 */
export function PendingCreates({
  kind,
  onOpen,
}: {
  kind: Kind;
  /** Tapping a waiting row (customers: start a quote or job for them before they sync). */
  onOpen?: (op: { ref: string; name: string }) => void;
}) {
  const sync = useSync();
  const ops = sync.ops.filter((o) => o.kind === 'action' && o.path === `/${kind}s`);
  if (!ops.length) return null;
  const failed = ops.some((o) => o.status !== 'pending');
  return (
    <Section
      header="Waiting to sync"
      footer={
        <>
          Saved on this phone.{' '}
          {kind === 'customer'
            ? 'Tap one to start a quote or job for them now; it’s sent straight after the customer.'
            : `The ${NOUN[kind]} number is given when it syncs.`}{' '}
          {failed && <Link to="/sync">Fix in Sync</Link>}
        </>
      }
    >
      <List label={`New ${NOUN[kind]}s waiting to sync`}>
        {ops.map((op) => {
          const sub =
            op.status === 'pending'
              ? `Saved ${formatDateTime(op.createdAt)}`
              : `Couldn’t add: ${op.error ?? 'the server refused it'}`;
          const pill =
            op.status === 'pending' ? (
              <Pill tone="orange">Waiting</Pill>
            ) : (
              <Pill tone="red">Needs you</Pill>
            );
          return (
            <li key={op.id}>
              {onOpen && op.status === 'pending' ? (
                <ButtonRow
                  onClick={() => onOpen({ ref: op.entityId, name: op.label })}
                  title={op.label}
                  sub={sub}
                  meta={pill}
                  chevron
                />
              ) : (
                <StaticRow>
                  <span className="row__main">
                    <span className="row__title">{op.label}</span>
                    <span className="row__sub">{sub}</span>
                  </span>
                  <span className="row__meta">{pill}</span>
                </StaticRow>
              )}
            </li>
          );
        })}
      </List>
    </Section>
  );
}
