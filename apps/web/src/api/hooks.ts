import { canSeePrices, defaultAccess, type Access } from '@lse/shared';
import type {
  AppointmentCreate,
  AppointmentListItemDto,
  AppointmentUpdate,
  MemberDto,
  RunningTimerDto,
  CustomerCreate,
  CustomerDetailDto,
  CustomerDto,
  JobCreate,
  JobDetailDto,
  JobStageCreate,
  JobStageDto,
  JobStageRef,
  JobStageUpdate,
  JobSummaryDto,
  Page,
  QuoteCreate,
  QuoteDetailDto,
  QuoteLineInput,
  QuoteStatus,
  QuoteSummaryDto,
  ReadinessDto,
  SettingsDto,
  SettingsUpdate,
} from '@lse/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  createOrQueue,
  getOutbox,
  NeedsAttentionError,
  saveJob,
  saveQuote,
  sendOrQueue,
  timerAction,
} from '../offline';
import { clearAllDrafts } from '../lib/draft';
import { persister } from '../offline/persist';
import { api, ApiError, newIdempotencyKey, setCsrfToken } from './client';

export interface Me {
  user: { id: string; name: string; email: string };
  tenant: {
    id: string;
    name: string;
    defaultMarkupBp: number;
    labourRatePence: number;
    quoteValidDays: number;
  };
  role: string;
  /** What this person may open (set by an admin); older servers leave it out. */
  access?: Access;
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
};

export interface SessionInfo {
  user: { id: string; name: string; email: string };
  memberships: { tenantId: string; tenantName: string; role: string }[];
  tenantId: string | null;
  role: string | null;
  csrfToken: string;
}

export const keys = {
  session: ['session'] as const,
  settings: ['settings'] as const,
  readiness: ['readiness'] as const,
  me: ['me'] as const,
  customers: (q?: string, archived = false) =>
    archived ? (['customers', q ?? '', 'archived'] as const) : (['customers', q ?? ''] as const),
  customer: (id: string) => ['customer', id] as const,
  quotes: (status?: QuoteStatus, q?: string) => ['quotes', status ?? 'all', q ?? ''] as const,
  quote: (id: string) => ['quote', id] as const,
  jobs: (filter: string, q?: string) => ['jobs', filter, q ?? ''] as const,
  stages: ['job-stages'] as const,
  job: (id: string) => ['job', id] as const,
};

/** null = signed out (401). Other errors (e.g. offline) are thrown so we don't sign people out by mistake. */
export const useSession = () =>
  useQuery({
    queryKey: keys.session,
    queryFn: async () => {
      try {
        const s = await api<SessionInfo>('GET', '/auth/session');
        setCsrfToken(s.csrfToken);
        return s;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 10 * 60_000,
    retry: false,
  });

export const useRequestLink = () =>
  useMutation({
    mutationFn: (email: string) =>
      api<{ ok: true; message: string }>('POST', '/auth/request-link', { email }),
  });

export const useVerifyLink = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api<{ csrfToken: string }>('POST', '/auth/verify', { token }),
    onSuccess: (r) => {
      setCsrfToken(r.csrfToken);
      qc.clear();
    },
  });
};

export const useSignOut = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api<void>('POST', '/auth/logout');
      // Nothing from this business stays on the device after signing out.
      await getOutbox().clear();
      await persister.removeClient();
      clearAllDrafts();
    },
    onSuccess: () => {
      setCsrfToken(null);
      // Drop every cached record so nothing from this business stays on screen.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      qc.setQueryData(keys.session, null);
    },
  });
};

export const useSettings = () =>
  useQuery({ queryKey: keys.settings, queryFn: () => api<SettingsDto>('GET', '/settings') });

export const useReadiness = () =>
  useQuery({
    queryKey: keys.readiness,
    queryFn: () => api<ReadinessDto>('GET', '/settings/readiness'),
  });

/** Owner sets (data URL) or removes (null) the business logo. */
export function useSetLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dataUrl: string | null) =>
      dataUrl
        ? api<SettingsDto>('PUT', '/settings/logo', { dataUrl })
        : api<SettingsDto>('DELETE', '/settings/logo'),
    onSuccess: (s) => qc.setQueryData(keys.settings, s),
  });
}

export const useUpdateSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SettingsUpdate) => api<SettingsDto>('PATCH', '/settings', input),
    onSuccess: (s) => {
      qc.setQueryData(keys.settings, s);
      void qc.invalidateQueries({ queryKey: ['schedule-rules'] });
      void qc.invalidateQueries({ queryKey: keys.readiness });
      void qc.invalidateQueries({ queryKey: keys.me });
    },
  });
};

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api<Me>('GET', '/me'), staleTime: 5 * 60_000 });

/**
 * What the signed-in person may see. Until /me loads, nothing is assumed (so blocked areas never
 * flash on screen); the API enforces the same rules either way.
 */
/** Prices and money show only with Quotes and pricing or Accounts access (the API strips them too). */
export const usePricesVisible = () => canSeePrices(useAccess());

export function useAccess(): Access & { ready: boolean } {
  const me = useMe().data;
  if (!me) return { isAdmin: false, areas: [], ready: false };
  const a =
    me.access ??
    defaultAccess((me.role as Parameters<typeof defaultAccess>[0] | undefined) ?? 'staff');
  return { ...a, ready: true };
}

export const useCustomers = (q?: string, archived = false) =>
  useQuery({
    queryKey: keys.customers(q, archived),
    queryFn: ({ signal }) =>
      api<Page<CustomerDto>>(
        'GET',
        `/customers${qs({ q, limit: 200, archived: archived ? 'true' : undefined })}`,
        undefined,
        { signal },
      ),
    placeholderData: keepPreviousData,
  });

export const useCustomer = (id: string) =>
  useQuery({
    queryKey: keys.customer(id),
    queryFn: () => api<CustomerDetailDto>('GET', `/customers/${id}`),
    enabled: !!id,
  });

export const useQuotes = (status?: QuoteStatus, q?: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: keys.quotes(status, q),
    queryFn: ({ signal }) =>
      api<Page<QuoteSummaryDto>>('GET', `/quotes${qs({ status, q, limit: 100 })}`, undefined, {
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useQuote = (id: string) =>
  useQuery({
    queryKey: keys.quote(id),
    queryFn: () => api<QuoteDetailDto>('GET', `/quotes/${id}`),
  });

/** filter: 'active', 'all', 'mine' (active and assigned to me), or a stage id. */
export const useJobs = (filter: string, q?: string) =>
  useQuery({
    queryKey: keys.jobs(filter, q),
    queryFn: ({ signal }) =>
      api<Page<JobSummaryDto>>(
        'GET',
        `/jobs${qs({
          active: filter === 'active' || filter === 'mine' ? true : undefined,
          mine: filter === 'mine' ? true : undefined,
          stageId:
            filter !== 'active' && filter !== 'all' && filter !== 'mine' ? filter : undefined,
          q,
          limit: 100,
        })}`,
        undefined,
        { signal },
      ),
    placeholderData: keepPreviousData,
  });

export const useJob = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.job(id),
    queryFn: () => api<JobDetailDto>('GET', `/jobs/${id}`),
    enabled: enabled && !!id,
  });

/* -------------------------------- mutations -------------------------------- */

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CustomerCreate) =>
      createOrQueue<CustomerDetailDto>('customer', input, input.name),
    onSuccess: (r) => {
      if (r.status === 'queued') return;
      const c = r.record;
      qc.setQueryData(keys.customer(c.id), c);
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
}

export function useCreateQuote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QuoteCreate) =>
      createOrQueue<QuoteDetailDto>('quote', input, input.title?.trim() || 'New quote'),
    onSuccess: (r) => {
      if (r.status === 'queued') return;
      const q = r.record;
      qc.setQueryData(keys.quote(q.id), q);
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: keys.customer(q.customerId) });
    },
  });
}

export interface QuotePatch {
  title?: string;
  notes?: string | null;
  validDays?: number;
  siteId?: string | null;
  lines?: QuoteLineInput[];
}

export function useUpdateQuote(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['quote-save', id],
    // Through the outbox: on the device first, then the server (cache updates when it confirms).
    mutationFn: (patch: QuotePatch) => saveQuote(id, { ...patch }),
    onSuccess: (result) => {
      if (result === 'synced') void qc.invalidateQueries({ queryKey: ['quotes'] });
    },
  });
}

type QuoteAction = 'send' | 'revise' | 'decline' | 'accept';
export function useQuoteAction(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      action,
      acceptedOptions,
    }: {
      action: QuoteAction;
      acceptedOptions?: string[];
    }) =>
      api<QuoteDetailDto>(
        'POST',
        `/quotes/${id}/${action}`,
        action === 'accept' ? { acceptedOptions: acceptedOptions ?? [] } : undefined,
      ),
    onSuccess: (q) => {
      qc.setQueryData(keys.quote(id), q);
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: keys.customer(q.customerId) });
    },
  });
}

/** Use the customer's credit when this quote's work is invoiced (owner; the Approve sheet confirms). */
export function useQuoteCreditChoice(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (useCredit: boolean | null) =>
      api<QuoteDetailDto>('PUT', `/quotes/${id}/credit`, { useCredit }),
    onSuccess: (q) => {
      qc.setQueryData(keys.quote(id), q);
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

/** Use the customer's credit when this job is invoiced (owner; the Approve sheet confirms). */
export function useJobCreditChoice(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (useCredit: boolean | null) =>
      api<{ useCredit: boolean | null }>('PUT', `/jobs/${id}/credit`, { useCredit }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.job(id) });
    },
  });
}

export function useConvertQuote(id: string) {
  const qc = useQueryClient();
  // One key per screen visit: a double tap or retry can never create two jobs.
  const [key] = useState(newIdempotencyKey);
  return useMutation({
    mutationFn: () =>
      api<JobDetailDto>('POST', `/quotes/${id}/convert`, undefined, { idempotencyKey: key }),
    onSuccess: (job) => {
      qc.setQueryData(keys.job(job.id), job);
      void qc.invalidateQueries({ queryKey: keys.quote(id) });
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      void qc.invalidateQueries({ queryKey: keys.customer(job.customerId) });
    },
  });
}

export function useCreateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: JobCreate) =>
      createOrQueue<JobDetailDto>('job', input, input.title?.trim() || 'New job'),
    onSuccess: (r) => {
      if (r.status === 'queued') return;
      const j = r.record;
      qc.setQueryData(keys.job(j.id), j);
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      void qc.invalidateQueries({ queryKey: keys.customer(j.customerId) });
    },
  });
}

/** The business's job stages, in display order. Rarely change, so cached for a while. */
export const useJobStages = () =>
  useQuery({
    queryKey: keys.stages,
    queryFn: () => api<JobStageDto[]>('GET', '/job-stages'),
    staleTime: 5 * 60_000,
  });

function useStageMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.stages });
      // Names and colours show on every job chip.
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      void qc.invalidateQueries({ queryKey: ['job'] });
    },
  });
}
export const useCreateStage = () =>
  useStageMutation((input: JobStageCreate) => api<JobStageDto>('POST', '/job-stages', input));
export const useUpdateStage = () =>
  useStageMutation(({ id, ...input }: JobStageUpdate & { id: string }) =>
    api<JobStageDto>('PATCH', `/job-stages/${id}`, input),
  );
/** Drag to reorder: the list shows the new order at once and goes back if the server refuses. */
export function useReorderStages() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api<JobStageDto[]>('PUT', '/job-stages/order', { ids }),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: keys.stages });
      const before = qc.getQueryData<JobStageDto[]>(keys.stages);
      if (before) {
        const byId = new Map(before.map((s) => [s.id, s]));
        qc.setQueryData<JobStageDto[]>(
          keys.stages,
          ids.flatMap((id, i) => {
            const s = byId.get(id);
            return s ? [{ ...s, sortOrder: (i + 1) * 10 }] : [];
          }),
        );
      }
      return { before };
    },
    onError: (_e, _ids, ctx) => {
      if (ctx?.before) qc.setQueryData(keys.stages, ctx.before);
    },
    onSuccess: (list) => qc.setQueryData(keys.stages, list),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.stages });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}
export const useDeleteStage = () =>
  useStageMutation((id: string) => api<null>('DELETE', `/job-stages/${id}`));

/**
 * Stage change by hand: the list updates instantly and the change is written to the device
 * (outbox). Resolves 'synced' once the server confirmed, or 'queued' if it will sync later.
 * Rolls back only if it couldn't even be stored on the device.
 */
export function useSetJobStage() {
  const qc = useQueryClient();
  return useMutation({
    // Through the outbox: saved on the device first, so it works with no signal.
    mutationFn: async ({ id, stage }: { id: string; stage: JobStageRef }) => {
      await qc.cancelQueries({ queryKey: ['jobs'] });
      const snapshots = qc.getQueriesData<Page<JobSummaryDto>>({ queryKey: ['jobs'] });
      const detail = qc.getQueryData<JobDetailDto>(keys.job(id));
      const showLocally = () => {
        for (const [key, data] of snapshots) {
          if (!data) continue;
          qc.setQueryData<Page<JobSummaryDto>>(key, {
            ...data,
            items: data.items.map((j) => (j.id === id ? { ...j, stage } : j)),
          });
        }
        if (detail) qc.setQueryData<JobDetailDto>(keys.job(id), { ...detail, stage });
      };
      try {
        return await saveJob(id, { stageId: stage.id }, showLocally);
      } catch (e) {
        // Stored on the device but needs a decision: keep showing it (the Sync screen explains).
        if (!(e instanceof NeedsAttentionError)) {
          for (const [key, data] of snapshots) qc.setQueryData(key, data);
          if (detail) qc.setQueryData(keys.job(id), detail);
        }
        throw e;
      }
    },
    onSettled: (result, _e, v) => {
      if (result === 'synced') {
        void qc.invalidateQueries({ queryKey: ['jobs'] });
        void qc.invalidateQueries({ queryKey: keys.job(v.id) }); // fresh history
        void qc.invalidateQueries({ queryKey: keys.stages }); // job counts
      }
    },
  });
}

/* ------------------------- people, schedule, timer ------------------------- */

/** S1 booking rules, readable by everyone who books (Settings › Schedule sets them). */
export const useScheduleRules = () =>
  useQuery({
    queryKey: ['schedule-rules'],
    queryFn: () => api<{ stopDoubleBooking: boolean }>('GET', '/schedule-rules'),
    staleTime: 60_000,
  });

export const useMembers = () =>
  useQuery({
    queryKey: ['members'],
    queryFn: () => api<MemberDto[]>('GET', '/members'),
    staleTime: 10 * 60_000,
  });

/** After anything that changes a job's appointments, assignees or timer. */
function refreshJob(qc: ReturnType<typeof useQueryClient>, j: JobDetailDto) {
  qc.setQueryData(keys.job(j.id), j);
  void qc.invalidateQueries({ queryKey: ['jobs'] });
  void qc.invalidateQueries({ queryKey: ['appointments'] });
  void qc.invalidateQueries({ queryKey: keys.stages });
}

/** What a booking or assignment did: sent, or saved on this device to send later. */
export interface ScheduleResult {
  queued: boolean;
  /** The job as the server now has it, or (queued) as this device shows it. */
  job: JobDetailDto | undefined;
}

/** Shows a queued change on the cached job, so it's there after a reload with no signal. */
function patchCachedJob(
  qc: ReturnType<typeof useQueryClient>,
  id: string,
  fn: (j: JobDetailDto) => JobDetailDto,
) {
  const j = qc.getQueryData<JobDetailDto>(keys.job(id));
  if (!j) return undefined;
  const next = fn(j);
  qc.setQueryData(keys.job(id), next);
  return next;
}

/** Assign or remove someone. Works with no signal (sent when it's back). */
export function useAssign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      job,
      userId,
      name,
      remove,
    }: {
      job: { id: string; number: string };
      userId: string;
      name: string;
      remove?: boolean;
    }): Promise<ScheduleResult> => {
      const r = await sendOrQueue<JobDetailDto>({
        job,
        method: remove ? 'DELETE' : 'POST',
        path: remove ? `/jobs/${job.id}/assignees/${userId}` : `/jobs/${job.id}/assignees`,
        body: remove ? undefined : { userId },
        meta: { userName: name },
      });
      if (r.status === 'done') {
        refreshJob(qc, r.record);
        return { queued: false, job: r.record };
      }
      const shown = patchCachedJob(qc, job.id, (j) => ({
        ...j,
        assignees: remove
          ? j.assignees.filter((a) => a.userId !== userId)
          : j.assignees.some((a) => a.userId === userId)
            ? j.assignees
            : [...j.assignees, { userId, name }],
      }));
      return { queued: true, job: shown };
    },
  });
}

export const appointmentKey = (from: string, to: string) => ['appointments', from, to] as const;

export const useAppointments = (from: Date, to: Date) =>
  useQuery({
    queryKey: appointmentKey(from.toISOString(), to.toISOString()),
    queryFn: ({ signal }) =>
      api<AppointmentListItemDto[]>(
        'GET',
        `/appointments${qs({ from: from.toISOString(), to: to.toISOString() })}`,
        undefined,
        { signal },
      ),
    placeholderData: keepPreviousData,
  });

/** Book an appointment. Works with no signal: saved on this device and booked when it's back. */
export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      job,
      ...input
    }: AppointmentCreate & {
      job: { id: string; number: string; title: string };
    }): Promise<ScheduleResult> => {
      const r = await sendOrQueue<JobDetailDto>({
        job,
        method: 'POST',
        path: `/jobs/${job.id}/appointments`,
        body: { ...input },
        meta: { jobNumber: job.number, jobTitle: job.title },
      });
      if (r.status === 'done') {
        refreshJob(qc, r.record);
        return { queued: false, job: r.record };
      }
      const shown = patchCachedJob(qc, job.id, (j) => ({
        ...j,
        appointments: [
          ...j.appointments,
          {
            id: `pending:${r.opId}`,
            startsAt: new Date(input.startsAt).toISOString(),
            endsAt: new Date(input.endsAt).toISOString(),
            userId: input.userId ?? null,
          },
        ],
      }));
      return { queued: true, job: shown };
    },
  });
}

/**
 * Move/resize/reassign: the calendar updates at once. With no signal the change is kept on this
 * device and sent later; it rolls back only if the server refuses it.
 */
export function useMoveAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      job,
      ...input
    }: AppointmentUpdate & { id: string; job: { id: string; number: string } }) => {
      const r = await sendOrQueue<AppointmentListItemDto>({
        job,
        method: 'PATCH',
        path: `/appointments/${id}`,
        body: { ...input },
        meta: { result: 'appointment', appointmentId: id },
      });
      return r.status === 'done' ? { queued: false } : { queued: true };
    },
    onMutate: async ({ id, startsAt, endsAt, userId }) => {
      await qc.cancelQueries({ queryKey: ['appointments'] });
      const snapshots = qc.getQueriesData<AppointmentListItemDto[]>({ queryKey: ['appointments'] });
      for (const [key, list] of snapshots)
        if (list)
          qc.setQueryData(
            key,
            list.map((a) =>
              a.id === id
                ? {
                    ...a,
                    startsAt: new Date(startsAt).toISOString(),
                    endsAt: new Date(endsAt).toISOString(),
                    ...(userId !== undefined ? { userId } : {}),
                  }
                : a,
            ),
          );
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      for (const [key, list] of ctx?.snapshots ?? []) qc.setQueryData(key, list);
    },
    onSettled: (r, _e, v) => {
      if (r?.queued) return; // keep showing it; refreshed when it syncs
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: keys.job(v.job.id) });
    },
  });
}

export function useDeleteAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<JobDetailDto>('DELETE', `/appointments/${id}`),
    onSuccess: (j) => refreshJob(qc, j),
  });
}

export const useRunningTimer = () =>
  useQuery({
    queryKey: ['timer'],
    queryFn: () => api<RunningTimerDto | null>('GET', '/timer'),
  });

/**
 * Timer start/stop. Works offline: recorded on the device with the real time, shown at once, sent
 * when there's signal. `switch` stops a timer running on another job first.
 */
export function useTimer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      job: { id: string; number: string; title: string };
      action: 'start' | 'stop';
      switch?: boolean;
    }) => {
      const at = new Date();
      const previous = qc.getQueryData<RunningTimerDto | null>(['timer']);
      const detail = qc.getQueryData<JobDetailDto>(keys.job(v.job.id));
      const startedAt = at.toISOString();
      const next: RunningTimerDto | null =
        v.action === 'start'
          ? { jobId: v.job.id, jobNumber: v.job.number, jobTitle: v.job.title, startedAt }
          : null;
      qc.setQueryData(['timer'], () => next);
      if (detail)
        qc.setQueryData<JobDetailDto>(keys.job(v.job.id), {
          ...detail,
          timerRunning: v.action === 'start',
          timerStartedAt: v.action === 'start' ? startedAt : null,
        });
      if (previous && previous.jobId !== v.job.id) {
        const other = qc.getQueryData<JobDetailDto>(keys.job(previous.jobId));
        if (other)
          qc.setQueryData<JobDetailDto>(keys.job(previous.jobId), {
            ...other,
            timerRunning: false,
            timerStartedAt: null,
          });
      }
      try {
        return await timerAction(v.job, v.action, { switch: v.switch, at });
      } catch (e) {
        if (!(e instanceof NeedsAttentionError)) {
          qc.setQueryData(['timer'], () => previous ?? null);
          if (detail) qc.setQueryData(keys.job(v.job.id), detail);
        }
        throw e;
      }
    },
    onSettled: (result, _e, v) => {
      if (result === 'synced') {
        void qc.invalidateQueries({ queryKey: ['timer'] });
        void qc.invalidateQueries({ queryKey: keys.job(v.job.id) });
        void qc.invalidateQueries({ queryKey: ['jobs'] });
      }
    },
  });
}
