import type {
  JobDetailDto,
  JobLineCreate,
  JobLineUpdate,
  JobNoteDto,
  JobTaskDto,
  ChecklistTemplate,
  JobPhotoDto,
  PhotoUpload,
  TimesheetCreate,
  TimesheetUpdate,
} from '@lse/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sendOrQueue } from '../offline';
import { api } from './client';
import { keys } from './hooks';

/** Time and materials change the job, its costing and the reports. */
function useJobChange<V>(fn: (v: V) => Promise<JobDetailDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (j) => {
      qc.setQueryData(keys.job(j.id), j);
      for (const k of ['jobs', 'job-costing', 'reports', 'job-invoicing'])
        void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

type JobRef = { id: string; number: string };
/** 'queued' = no signal: saved on this device (shown as "Waiting") and sent when back online. */
export type AddResult = { queued: boolean };

/**
 * Adds that work with no signal: sent at once if possible, otherwise kept in the outbox with the
 * same Idempotency-Key, so a send that did reach the server is never added twice.
 */
function useJobAdd<V extends object>(
  path: (jobId: string) => string,
  meta?: Record<string, unknown>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ job, ...input }: V & { job: JobRef }): Promise<AddResult> => {
      const r = await sendOrQueue<unknown>({
        job,
        method: 'POST',
        path: path(job.id),
        body: { ...input },
        meta,
      });
      if (r.status === 'queued') return { queued: true };
      if (meta?.result === 'notes' || meta?.result === 'photos' || meta?.result === 'tasks')
        qc.setQueryData([`job-${meta.result}`, job.id], r.record);
      else {
        qc.setQueryData(keys.job(job.id), r.record);
        for (const k of ['jobs', 'job-costing', 'reports', 'job-invoicing'])
          void qc.invalidateQueries({ queryKey: [k] });
      }
      return { queued: false };
    },
  });
}

export const useAddTimesheet = () => useJobAdd<TimesheetCreate>((id) => `/jobs/${id}/timesheets`);
export const useUpdateTimesheet = () =>
  useJobChange(({ id, ...input }: TimesheetUpdate & { id: string }) =>
    api<JobDetailDto>('PATCH', `/timesheets/${id}`, input),
  );
export const useDeleteTimesheet = () =>
  useJobChange((id: string) => api<JobDetailDto>('DELETE', `/timesheets/${id}`));

export const useAddJobLine = () => useJobAdd<JobLineCreate>((id) => `/jobs/${id}/lines`);
export const useUpdateJobLine = () =>
  useJobChange(({ id, ...input }: JobLineUpdate & { id: string }) =>
    api<JobDetailDto>('PATCH', `/job-lines/${id}`, input),
  );
export const useDeleteJobLine = () =>
  useJobChange((id: string) => api<JobDetailDto>('DELETE', `/job-lines/${id}`));

export const useNotes = (jobId: string) =>
  useQuery({
    queryKey: ['job-notes', jobId],
    queryFn: () => api<JobNoteDto[]>('GET', `/jobs/${jobId}/notes`),
  });
export const useAddNote = () =>
  useJobAdd<{ body: string }>((id) => `/jobs/${id}/notes`, { result: 'notes' });
export function useUpdateNote(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: string }) =>
      api<JobNoteDto[]>('PATCH', `/notes/${v.id}`, { body: v.body }),
    onSuccess: (n) => qc.setQueryData(['job-notes', jobId], n),
  });
}
export function useDeleteNote(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<JobNoteDto[]>('DELETE', `/notes/${id}`),
    onSuccess: (n) => qc.setQueryData(['job-notes', jobId], n),
  });
}

export const usePhotos = (jobId: string) =>
  useQuery({
    queryKey: ['job-photos', jobId],
    queryFn: () => api<JobPhotoDto[]>('GET', `/jobs/${jobId}/photos`),
  });
/** Works with no signal too: the resized photo waits on this phone and uploads later. */
export const useAddPhoto = () =>
  useJobAdd<PhotoUpload>((id) => `/jobs/${id}/photos`, { result: 'photos' });
export function useDeletePhoto(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<JobPhotoDto[]>('DELETE', `/photos/${id}`),
    onSuccess: (p) => qc.setQueryData(['job-photos', jobId], p),
  });
}

/* -------------------------------- checklist -------------------------------- */

export const useTasks = (jobId: string) =>
  useQuery({
    queryKey: ['job-tasks', jobId],
    queryFn: () => api<JobTaskDto[]>('GET', `/jobs/${jobId}/tasks`),
  });
/** One task, or one per line. Works with no signal (sent once when back online). */
export const useAddTasks = () =>
  useJobAdd<{ text: string }>((id) => `/jobs/${id}/tasks`, { result: 'tasks' });
/**
 * Tick or untick. With no signal the tick waits in the outbox (setting done again is harmless),
 * and the list shows it ticked, marked as waiting, until it is sent.
 */
export function useTickTask(job: JobRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; done: boolean }): Promise<AddResult> => {
      const r = await sendOrQueue<JobTaskDto[]>({
        job,
        method: 'PATCH',
        path: `/tasks/${v.id}`,
        body: { done: v.done },
        meta: { result: 'tasks' },
      });
      if (r.status === 'queued') return { queued: true };
      qc.setQueryData(['job-tasks', job.id], r.record);
      return { queued: false };
    },
  });
}
export function useUpdateTask(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; text: string }) =>
      api<JobTaskDto[]>('PATCH', `/tasks/${v.id}`, { text: v.text }),
    onSuccess: (t) => qc.setQueryData(['job-tasks', jobId], t),
  });
}
export function useMoveTask(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; move: 'up' | 'down' }) =>
      api<JobTaskDto[]>('PATCH', `/tasks/${v.id}`, { move: v.move }),
    onSuccess: (t) => qc.setQueryData(['job-tasks', jobId], t),
  });
}
/**
 * Drag to reorder: the list shows the new order at once; if the server refuses (no signal, or
 * the checklist changed on another phone) the saved order comes back.
 */
export function useReorderTasks(jobId: string) {
  const qc = useQueryClient();
  const key = ['job-tasks', jobId];
  return useMutation({
    mutationFn: (tasks: JobTaskDto[]) =>
      api<JobTaskDto[]>('PUT', `/jobs/${jobId}/tasks/order`, { ids: tasks.map((t) => t.id) }),
    onMutate: async (tasks) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<JobTaskDto[]>(key);
      qc.setQueryData(key, tasks);
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      void qc.invalidateQueries({ queryKey: key });
    },
    onSuccess: (t) => qc.setQueryData(key, t),
  });
}
export function useDeleteTask(jobId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<JobTaskDto[]>('DELETE', `/tasks/${id}`),
    onSuccess: (t) => qc.setQueryData(['job-tasks', jobId], t),
  });
}

/** Saved checklists: everyone reads them (offline too, from the cache); the owner edits them. */
export const useChecklistTemplates = () =>
  useQuery({
    queryKey: ['checklist-templates'],
    queryFn: () => api<ChecklistTemplate[]>('GET', '/checklist-templates'),
    staleTime: 5 * 60_000,
  });
export function useSaveChecklistTemplates() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (list: ChecklistTemplate[]) =>
      api<ChecklistTemplate[]>('PUT', '/checklist-templates', list),
    onSuccess: (l) => qc.setQueryData(['checklist-templates'], l),
  });
}
