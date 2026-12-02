const fmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export const formatDateTime = (iso: string) => fmt.format(new Date(iso));

const CREATED: Record<string, string> = {
  '/customers': 'New customer',
  '/quotes': 'New quote',
  '/jobs': 'New job',
};
/** What a queued one-off action was, in words. */
export function describeAction(path: string, method: string = 'POST'): string {
  if (path.endsWith('/timer/start')) return 'Timer started';
  if (path.endsWith('/timer/stop')) return 'Timer stopped';
  if (/^\/jobs\/[^/]+\/appointments$/.test(path)) return 'Appointment booked';
  if (/^\/jobs\/[^/]+\/timesheets$/.test(path)) return 'Time logged';
  if (/^\/jobs\/[^/]+\/lines$/.test(path)) return 'Material added';
  if (/^\/jobs\/[^/]+\/notes$/.test(path)) return 'Note added';
  if (/^\/jobs\/[^/]+\/photos$/.test(path)) return 'Photo added';
  if (/^\/customers\/[^/]+\/sites$/.test(path)) return 'Site added';
  if (/^\/customers\/[^/]+\/contacts$/.test(path)) return 'Contact added';
  if (/^\/sites\/[^/]+$/.test(path)) return 'Site changed';
  if (/^\/contacts\/[^/]+$/.test(path))
    return method === 'DELETE' ? 'Contact deleted' : 'Contact changed';
  if (/^\/appointments\/[^/]+$/.test(path) && method === 'PATCH') return 'Appointment moved';
  if (/^\/jobs\/[^/]+\/assignees/.test(path))
    return method === 'DELETE' ? 'Person taken off the job' : 'Person assigned';
  return CREATED[path] ?? 'Change';
}
