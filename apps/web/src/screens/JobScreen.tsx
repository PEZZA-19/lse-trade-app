import {
  formatMinutes,
  formatPence,
  formatQty,
  CONTACT_ROLE_LABELS,
  STAGE_CAUSE_LABEL,
  type JobLineDto,
} from '@lse/shared';
import { useState } from 'react';
import { Elapsed, TimerButton } from '../components/Timer';
import { formatDayShort, formatRange, formatTime } from '../lib/dates';
import { AppointmentSheet, type AppointmentSheetState } from './sheets/AppointmentSheet';
import { AssignSheet } from './sheets/AssignSheet';
import { JobInvoicesSection } from './invoices/JobInvoicesSection';
import { CreditSection } from './job/CreditSection';
import { QuoteVsActual } from './job/QuoteVsActual';
import { TimeSection } from './job/TimeSection';
import { MaterialsSection } from './job/MaterialsSection';
import { NotesSection } from './job/NotesSection';
import { TasksSection } from './job/TasksSection';
import { useTasks } from '../api/jobDetail';
import { useToast } from '../components/Toast';
import { PhotosSection } from './job/PhotosSection';
import { NewJobSheet } from './sheets/NewJobSheet';
import { EditJobSheet, PLACE_LABEL as PLACE } from './job/EditJobSheet';
import { useParams } from 'react-router';
import { canSee } from '@lse/shared';
import {
  useAccess,
  useCustomer,
  useJob,
  useJobStages,
  useMe,
  useMembers,
  usePricesVisible,
} from '../api/hooks';
import { usePendingEdits } from '../offline';
import { overlayJob, SYNC_STATE_LABEL } from '../offline/overlay';
import { StageDot, StagePicker, StagePill, useChangeStage } from '../components/Stage';
import { formatDateTime } from './syncFormat';
import { IconCalendar, IconJobs, IconPhone, IconPin, IconQuotes } from '../components/icons';
import { directionsUrl } from '../lib/maps';
import {
  Button,
  ButtonRow,
  EmptyState,
  KeyValueRow,
  LinkRow,
  List,
  ListSkeleton,
  Page,
  Pill,
  Section,
  StaticRow,
} from '../components/ui';
import { initials, LINE_KIND_LABEL } from '../lib/status';

export function JobScreen() {
  const access = useAccess();
  const prices = usePricesVisible();
  const { id = '' } = useParams();
  const job = useJob(id);
  const stages = useJobStages();
  const members = useMembers();
  const memberName = (id: string) => members.data?.find((m) => m.userId === id)?.name ?? 'Someone';
  const [assigning, setAssigning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const role = useMe().data?.role;
  // The accountant reads; subcontractors record work but don't change the job itself.
  const canEdit = !!role && role !== 'accountant' && role !== 'subcontractor';
  const [booking, setBooking] = useState<AppointmentSheetState | null>(null);
  const { change, pendingId, set } = useChangeStage();
  const edit = usePendingEdits('job').get(id);
  // Loaded with the job so it's on the phone for later with no signal: the Edit sheet lists
  // its sites, and a site changed offline shows its address from here.
  const customer = useCustomer(job.data?.customerId ?? '');
  const siteEdited = !!edit && 'siteId' in edit.changes;
  const tasks = useTasks(id);
  const toast = useToast();

  if (job.isPending)
    return (
      <Page title="" back={{ label: 'Jobs', to: '/jobs' }}>
        <ListSkeleton rows={3} />
      </Page>
    );
  if (job.isError)
    return (
      <Page title="Job" back={{ label: 'Jobs', to: '/jobs' }}>
        <EmptyState
          icon={<IconJobs />}
          title="Couldn’t load this job"
          message={job.error.message}
          action={<Button onClick={() => job.refetch()}>Try again</Button>}
        />
      </Page>
    );
  // Edits still on this device show over the cached copy (also after a reload with no signal).
  const overlaid = overlayJob(job.data, edit, stages.data);
  const j =
    siteEdited && overlaid.siteId !== job.data.site?.id
      ? {
          ...overlaid,
          site: customer.data?.sites.find((s) => s.id === overlaid.siteId) ?? null,
        }
      : overlaid;
  const quoted = j.lines.filter((l) => l.source === 'quote');
  const pending = pendingId === j.id ? set.variables?.stage : undefined;
  // The job's own stage is always listed, even before the stage list has loaded.
  const options = stages.data?.some((s) => s.id === j.stage.id)
    ? stages.data
    : [j.stage, ...(stages.data ?? [])];

  return (
    <Page
      title={`Job ${j.number}`}
      subtitle={j.title}
      back={{ label: 'Jobs', to: '/jobs' }}
      actions={
        canEdit ? (
          <Button variant="plain" onClick={() => setEditing(true)}>
            Edit
          </Button>
        ) : undefined
      }
    >
      <div className="hero">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
        >
          <StagePill stage={pending ?? j.stage} />
          {pending ? (
            <span className="save-status save-status--pending">Saving…</span>
          ) : (
            j.syncState && (
              <span className="save-status save-status--pending">
                {SYNC_STATE_LABEL[j.syncState]}
              </span>
            )
          )}
        </div>
        <div className="hero__meta">
          {[j.customerName, j.site?.address, PLACE[j.placeOfWork]].filter(Boolean).join(' · ')}
        </div>
      </div>

      <Section header="Stage">
        <List className="form-list">
          <li>
            <StagePicker
              value={pending?.id ?? j.stage.id}
              options={options}
              disabled={!!pending}
              onChange={(to) => {
                change(j, to);
                // A reminder, not a block: the office may invoice before every box is ticked.
                const open = (tasks.data ?? []).filter((t) => !t.doneAt).length;
                if (to.systemKey === 'to_invoice' && open > 0)
                  toast.show(
                    `${open} checklist item${open === 1 ? '' : 's'} not ticked yet on job ${j.number}.`,
                  );
              }}
            />
          </li>
        </List>
      </Section>

      <Section
        header="Timer"
        footer={
          j.stage.systemKey === 'cancelled' && !j.timerRunning
            ? 'This job is cancelled. Move it to another stage to time it.'
            : j.totalMinutes
              ? `Total time on this job: ${formatMinutes(j.totalMinutes)}`
              : 'Starting the timer moves the job to In Progress. Works with no signal.'
        }
      >
        <List>
          <li>
            <div className="row">
              <span className="row__main">
                {j.timerRunning && j.timerStartedAt ? (
                  <>
                    <Elapsed startedAt={j.timerStartedAt} />
                    <span className="row__sub">Started {formatTime(j.timerStartedAt)}</span>
                  </>
                ) : (
                  <span className="row__title">Not running</span>
                )}
              </span>
              {(j.stage.systemKey !== 'cancelled' || j.timerRunning) && (
                <TimerButton compact job={j} />
              )}
            </div>
          </li>
        </List>
      </Section>

      <Section header="Assigned to">
        <List label="Assigned to">
          {j.assignees.map((a) => (
            <li key={a.userId}>
              <StaticRow>
                <span className="row__lead" aria-hidden>
                  {initials(a.name)}
                </span>
                <span className="row__main">
                  <span className="row__title">{a.name}</span>
                </span>
              </StaticRow>
            </li>
          ))}
          <li>
            <ButtonRow
              onClick={() => setAssigning(true)}
              title={
                <span style={{ color: 'var(--accent)' }}>
                  {j.assignees.length ? 'Change…' : 'Assign someone…'}
                </span>
              }
            />
          </li>
        </List>
      </Section>

      <Section header="Appointments">
        <List label="Appointments">
          {j.appointments.map((a) =>
            a.id.startsWith('pending:') ? (
              // Booked with no signal: on this phone, booked on the server when it's back.
              <li key={a.id}>
                <StaticRow>
                  <IconCalendar
                    width={22}
                    height={22}
                    color="var(--label-2)"
                    style={{ marginRight: 12 }}
                    aria-hidden
                  />
                  <span className="row__main">
                    <span className="row__title">{formatDayShort(new Date(a.startsAt))}</span>
                    <span className="row__sub">
                      {formatRange(a.startsAt, a.endsAt)}
                      {a.userId ? ` · ${memberName(a.userId)}` : ''} · Saved on this phone
                    </span>
                  </span>
                  <span className="row__meta">
                    <Pill tone="orange">Waiting</Pill>
                  </span>
                </StaticRow>
              </li>
            ) : (
              <li key={a.id}>
                <ButtonRow
                  onClick={() =>
                    setBooking({
                      mode: 'edit',
                      appointment: { ...a, jobId: j.id, jobNumber: j.number, jobTitle: j.title },
                    })
                  }
                  lead={
                    <IconCalendar
                      width={22}
                      height={22}
                      color="var(--accent)"
                      style={{ marginRight: 12 }}
                    />
                  }
                  title={formatDayShort(new Date(a.startsAt))}
                  sub={`${formatRange(a.startsAt, a.endsAt)}${a.userId ? ` · ${memberName(a.userId)}` : ''}`}
                  chevron
                />
              </li>
            ),
          )}
          <li>
            <ButtonRow
              onClick={() =>
                setBooking({
                  mode: 'create',
                  job: { id: j.id, number: j.number, title: j.title },
                })
              }
              title={<span style={{ color: 'var(--accent)' }}>Book appointment…</span>}
            />
          </li>
        </List>
      </Section>

      <TimeSection job={j} />

      {canSee(access, 'financials') && <JobInvoicesSection jobId={j.id} />}
      {canSee(access, 'financials') && <CreditSection job={j} />}

      <Section header="Customer">
        <List>
          <li>
            <LinkRow
              to={`/customers/${j.customerId}`}
              title={j.customerName}
              sub={
                j.site
                  ? j.site.label
                    ? `${j.site.label}: ${j.site.address}`
                    : j.site.address
                  : 'No site'
              }
            />
          </li>
          {j.site?.address && (
            <li>
              <a
                className="row row__link"
                href={directionsUrl(j.site.address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <IconPin width={22} height={22} color="var(--accent)" aria-hidden />
                <span className="row__main">
                  <span className="row__title">Directions</span>
                  <span className="row__sub">Opens Maps</span>
                </span>
              </a>
            </li>
          )}
          {j.site?.notes && (
            <li>
              <StaticRow>
                <span className="row__main">
                  <span className="row__sub">Access notes</span>
                  <span className="row__title note-body">{j.site.notes}</span>
                </span>
              </StaticRow>
            </li>
          )}
          {customer.data?.notes && (
            <li>
              <StaticRow>
                <span className="row__main">
                  <span className="row__sub">Customer notes</span>
                  <span className="row__title note-body">{customer.data.notes}</span>
                </span>
              </StaticRow>
            </li>
          )}
          {/* Who to ring about this job: contacts for this site, or for the customer generally. */}
          {(customer.data?.contacts ?? [])
            .filter((p) => p.phone && (!p.siteId || p.siteId === j.siteId))
            .slice(0, 3)
            .map((p) => (
              <li key={p.id}>
                <a className="row row__link" href={`tel:${p.phone}`}>
                  <IconPhone width={22} height={22} color="var(--green)" aria-hidden />
                  <span className="row__main">
                    <span className="row__title">Call {p.name}</span>
                    <span className="row__sub">
                      {CONTACT_ROLE_LABELS[p.role]} · {p.phone}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          {customer.data?.phone &&
            !customer.data.contacts.some((p) => p.phone === customer.data?.phone) && (
              <li>
                <a className="row row__link" href={`tel:${customer.data.phone}`}>
                  <IconPhone width={22} height={22} color="var(--green)" aria-hidden />
                  <span className="row__main">
                    <span className="row__title">Call {j.customerName}</span>
                    <span className="row__sub">{customer.data.phone}</span>
                  </span>
                </a>
              </li>
            )}
          {j.sourceQuoteId && (
            <li>
              <LinkRow
                to={`/quotes/${j.sourceQuoteId}`}
                lead={<IconQuotes width={22} height={22} color="var(--accent)" />}
                title={`From quote ${j.sourceQuoteNumber}${j.sourceQuoteRevision && j.sourceQuoteRevision > 1 ? ` rev ${String.fromCharCode(64 + j.sourceQuoteRevision)}` : ''}`}
                sub="What was quoted is kept below as the plan"
              />
            </li>
          )}
        </List>
      </Section>

      {j.description && (
        <Section header="Description">
          <List>
            <li>
              <div className="row" style={{ whiteSpace: 'pre-wrap' }}>
                {j.description}
              </div>
            </li>
          </List>
        </Section>
      )}

      {quoted.length > 0 && (
        <Section
          header="Quoted work"
          footer={
            canSee(access, 'financials')
              ? 'Invoice it from Invoices above: whole, a deposit, a percentage or the rest.'
              : undefined
          }
        >
          <List>
            {quoted.map((l) => (
              <JobLineRow key={l.id} line={l} prices={prices} />
            ))}
            {prices && (
              <li>
                <KeyValueRow label="Quoted total" value={formatPence(j.quotedTotalPence)} strong />
              </li>
            )}
          </List>
        </Section>
      )}

      <TasksSection job={j} />

      <MaterialsSection job={j} />

      <NotesSection job={j} />

      <PhotosSection job={j} />

      <QuoteVsActual jobId={j.id} />

      {j.history.length > 0 && (
        <Section header="History" footer="Every stage change, automatic or by hand.">
          <List label="Stage history">
            {[...j.history].reverse().map((h) => (
              <li key={h.id}>
                <StaticRow>
                  <StageDot colour={h.toColour} />
                  <span className="row__main">
                    <span className="row__title">
                      {h.fromName ? `${h.fromName} → ${h.toName}` : h.toName}
                    </span>
                    <span className="row__sub">
                      {[STAGE_CAUSE_LABEL[h.cause], h.userName, formatDateTime(h.createdAt)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </StaticRow>
              </li>
            ))}
          </List>
        </Section>
      )}
      {canEdit && (
        <Section>
          <List>
            <li>
              <ButtonRow
                onClick={() => setRepeating(true)}
                title={<span className="row-action">Repeat Job…</span>}
              />
            </li>
          </List>
        </Section>
      )}
      <NewJobSheet
        open={repeating}
        onClose={() => setRepeating(false)}
        repeat={{
          fromNumber: `job ${j.number}`,
          customerId: j.customerId,
          customerName: j.customerName,
          siteId: j.site?.id ?? null,
          title: j.title,
          description: j.description ?? null,
          placeOfWork: j.placeOfWork,
          checklist: (tasks.data ?? []).map((t) => t.text),
        }}
      />
      {editing && <EditJobSheet job={j} onClose={() => setEditing(false)} />}
      <AssignSheet open={assigning} job={j} onClose={() => setAssigning(false)} />
      <AppointmentSheet state={booking} onClose={() => setBooking(null)} />
    </Page>
  );
}

function JobLineRow({ line: l, prices }: { line: JobLineDto; prices: boolean }) {
  return (
    <li>
      <div className="row">
        <span className="row__main">
          <span className="row__title">{l.description}</span>
          <span className="row__sub">
            {l.source === 'supplier_bill' ? 'From supplier bill' : LINE_KIND_LABEL[l.kind]} ·{' '}
            {formatQty(l.qtyMilli)}
            {prices && <> × {formatPence(l.unitSellPence)}</>}
          </span>
        </span>
        {prices && (
          <span className="row__meta num" style={{ color: 'var(--label)' }}>
            {formatPence(l.totalPence)}
          </span>
        )}
      </div>
    </li>
  );
}
