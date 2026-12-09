import { readStoredZip } from '@lse/shared';
import { describe, expect, it } from 'vitest';
import { client, clientFor, seedCustomer } from './api-helpers';
import { addMember } from './helpers';

const text = (d: Uint8Array | string) => (typeof d === 'string' ? d : new TextDecoder().decode(d));

describe('download all data (M10 takeaway)', () => {
  it('owner gets one ZIP of CSVs for their business only, with no secrets', async () => {
    const c = await client();
    const cust = await seedCustomer(c, { name: 'Takeaway Test Farm' });
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Export me' }))
      .body;
    const other = await client();
    await seedCustomer(other, { name: 'Somebody Else Ltd' });

    const res = await c.session.request('GET', '/api/data-export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toMatch(/attachment; filename\*=UTF-8''.*\.zip/);
    const files = readStoredZip(new Uint8Array(await res.arrayBuffer()));
    const byName = new Map(files.map((f) => [f.name.split('/').pop()!, text(f.data)]));
    for (const f of [
      'README.txt',
      'business.csv',
      'people.csv',
      'customers.csv',
      'jobs.csv',
      'invoices.csv',
      'timesheets.csv',
    ])
      expect(byName.has(f), f).toBe(true);
    expect(byName.get('customers.csv')).toContain('Takeaway Test Farm');
    expect(byName.get('jobs.csv')).toContain(job.id);
    expect(byName.get('jobs.csv')).toContain('Export me');
    // Only this business.
    const all = [...byName.values()].join('\n');
    expect(all).not.toContain('Somebody Else Ltd');
    expect(all).not.toContain(other.tenantId);
    // No business id column, no secrets.
    expect(byName.get('customers.csv')!.split('\r\n')[0]).not.toMatch(/tenant/i);
    expect(byName.get('business.csv')!.split('\r\n')[0]).not.toMatch(/enquiry_?form_?key/i);
    expect(byName.get('job_photos.csv')!.split('\r\n')[0]).not.toMatch(/storage/i);
    expect(byName.get('README.txt')).toMatch(/customers\.csv: 1/);
  });

  it('staff and accountants are refused', async () => {
    const c = await client();
    for (const role of ['staff', 'accountant'] as const) {
      const m = await clientFor(await addMember(c.tenantId, role), c);
      expect((await m.req('GET', '/api/data-export')).status).toBe(403);
    }
  });
});

describe('when all the data was last downloaded', () => {
  it('is empty until the owner downloads, then shows when and who; owner only', async () => {
    const c = await client();
    expect((await c.req('GET', '/api/data-export/last')).body).toBeNull();
    await c.session.request('GET', '/api/data-export');
    const last = (await c.req('GET', '/api/data-export/last')).body;
    expect(last.byName).toBe('Test Owner');
    expect(Math.abs(Date.parse(last.at) - Date.now())).toBeLessThan(60_000);
    const staff = await clientFor(await addMember(c.tenantId, 'staff'), c);
    expect((await staff.req('GET', '/api/data-export/last')).status).toBe(403);
  });
});
