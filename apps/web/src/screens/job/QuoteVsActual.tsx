import { canSee, formatMinutes, formatPence, marginBp, type JobDetailDto } from '@lse/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAccess } from '../../api/hooks';
import { useJobCosting } from '../../api/team';
import { ButtonRow, KeyValueRow, List, Section } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { jobCostsCsv } from '../../lib/jobCostsCsv';
import { saveFile } from '../business/format';

const signed = (p: number) => `${p < 0 ? '−' : ''}${formatPence(Math.abs(p))}`;

/**
 * Reports and profit access only: what was quoted against what the job has really used, and the true profit
 * (revenue − labour at each person's cost rate − materials at cost). Updates as time and
 * materials are added.
 */
export function QuoteVsActual({ job }: { job: JobDetailDto }) {
  const allowed = canSee(useAccess(), 'reports');
  const c = useJobCosting(job.id, allowed);
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  if (!allowed || !c.data) return null;
  const costing = c.data;
  // Every time entry and line with cost and sell, for checking in a spreadsheet.
  const exportCsv = async () => {
    setSaving(true);
    try {
      await saveFile(jobCostsCsv(job, costing), job.number + ' costs.csv');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Couldn’t save the spreadsheet');
    } finally {
      setSaving(false);
    }
  };
  const { profit: p, quoted: q, labour } = c.data;
  const bp = marginBp(p.expectedProfitPence, p.revenuePence);
  const soFarBp = marginBp(p.profitPence, p.invoicedPence);
  return (
    <Section
      header="Quote vs Actual"
      footer={`Profit so far = invoiced − labour at each person’s cost rate (Settings › Team) − materials at what you paid. Expected = the quote − expected cost, where each cost is the quoted amount at cost or what has been spent already, whichever is higher. Only you see this.`}
    >
      {!c.data.allRatesSet && (
        <p className="readiness" role="note">
          Someone here has no cost rate, so their time is costed at the charge-out rate.{' '}
          <Link to="/settings">Set it in Settings › Team</Link>
        </p>
      )}
      <List className="form-list" label="Quote vs actual">
        <KeyValueRow
          label={
            p.quotedPence === null ? 'Revenue (job lines, not quoted)' : 'Revenue (quote, ex VAT)'
          }
          value={formatPence(p.revenuePence)}
          strong
        />
        <KeyValueRow
          label={`Labour quoted · ${formatMinutes(q.labourMinutes)}`}
          value={formatPence(q.labourPence)}
        />
        <KeyValueRow
          label={`Labour actual · ${formatMinutes(p.minutes)} at charge-out`}
          value={formatPence(p.chargeOutPence)}
        />
        {labour.map((l) => (
          <KeyValueRow
            key={l.userId}
            label={
              <span className="costing-person">
                {l.name} · {formatMinutes(l.minutes)} × {formatPence(l.ratePence)}/h
                {l.rateIsDefault ? ' (charge-out, no cost rate)' : ' cost'}
              </span>
            }
            value={formatPence(l.costPence)}
          />
        ))}
        <KeyValueRow label="Labour at cost" value={formatPence(p.labourPence)} />
        <KeyValueRow label="Materials quoted (sell)" value={formatPence(q.materialsPence)} />
        <KeyValueRow label="Materials actual (cost)" value={formatPence(p.materialsCostPence)} />
        <KeyValueRow label="Invoiced so far (ex VAT)" value={formatPence(p.invoicedPence)} />
        {p.creditUsedPence > 0 && (
          <KeyValueRow
            label="Customer credit used (lowers cost)"
            value={`−${formatPence(p.creditUsedPence)}`}
          />
        )}
        <KeyValueRow
          label={`Profit so far${soFarBp !== null ? ` · ${Math.round(soFarBp / 100)}%` : ''}`}
          value={
            <span style={{ color: p.profitPence < 0 ? 'var(--red)' : 'var(--green)' }}>
              {signed(p.profitPence)}
            </span>
          }
        />
        <KeyValueRow label="Expected cost" value={formatPence(p.expectedCostPence)} />
        <KeyValueRow
          label={`Expected profit${bp !== null ? ` · ${Math.round(bp / 100)}%` : ''}`}
          value={
            <span style={{ color: p.expectedProfitPence < 0 ? 'var(--red)' : 'var(--green)' }}>
              {signed(p.expectedProfitPence)}
            </span>
          }
          strong
        />
      </List>
      <List label="Job costs export">
        <li>
          <ButtonRow
            title="Job Costs Spreadsheet"
            sub={saving ? 'Saving…' : 'Every time entry and line, cost and sell (CSV)'}
            onClick={() => void exportCsv()}
          />
        </li>
      </List>
    </Section>
  );
}
