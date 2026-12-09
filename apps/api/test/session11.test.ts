import { describe, expect, it } from 'vitest';
import { client, clientFor, seedCustomer } from './api-helpers';
import { addMember, adminSql } from './helpers';

describe('a customer’s own quote chase time (Q53)', () => {
  it('is empty (the usual 7 days) until set; set, cleared, checked; quotes carry it', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    expect(cust.chaseAfterDays).toBeNull();
    const q = (
      await c.req('POST', '/api/quotes', {
        customerId: cust.id,
        title: 'Garden lights',
        lines: [{ kind: 'labour', description: 'Fit', qtyMilli: 1000 }],
      })
    ).body;
    expect(q.chaseAfterDays).toBeNull();

    const set = await c.req('PATCH', `/api/customers/${cust.id}`, { chaseAfterDays: 14 });
    expect(set.status).toBe(200);
    expect(set.body.chaseAfterDays).toBe(14);
    const list = (await c.req('GET', `/api/quotes?customerId=${cust.id}`)).body;
    const items = Array.isArray(list) ? list : list.items;
    expect(items.find((x: { id: string }) => x.id === q.id).chaseAfterDays).toBe(14);
    expect((await c.req('GET', `/api/quotes/${q.id}`)).body.chaseAfterDays).toBe(14);

    // Other fields left alone; out of range refused with the field named.
    expect(set.body.name).toBe(cust.name);
    for (const bad of [0, 91, 2.5]) {
      const r = await c.req('PATCH', `/api/customers/${cust.id}`, { chaseAfterDays: bad });
      expect(r.status).toBe(422);
      expect(r.body.error.details.fields.chaseAfterDays).toBeTruthy();
    }
    const cleared = await c.req('PATCH', `/api/customers/${cust.id}`, { chaseAfterDays: null });
    expect(cleared.body.chaseAfterDays).toBeNull();

    // Given when the customer is added, too.
    const other = await seedCustomer(c, { name: 'Quick Answer Ltd', chaseAfterDays: 3 });
    expect(other.chaseAfterDays).toBe(3);
  });

  it('who may change it follows who may edit customers (accountants can’t)', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const acc = await clientFor(await addMember(c.tenantId, 'accountant'), c);
    expect(
      (await acc.req('PATCH', `/api/customers/${cust.id}`, { chaseAfterDays: 10 })).status,
    ).toBe(403);
  });
});

describe('drag to reorder a job checklist', () => {
  it('saves the whole new order; a stale or repeated list changes nothing', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Board' })).body;
    const tasks = (
      await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'Isolate\nSwap board\nTest' })
    ).body as { id: string; text: string }[];
    const [a, b, t] = tasks.map((x) => x.id) as [string, string, string];
    const texts = (r: { body: { text: string }[] }) => r.body.map((x) => x.text);

    const r = await c.req('PUT', `/api/jobs/${job.id}/tasks/order`, { ids: [t, a, b] });
    expect(r.status).toBe(200);
    expect(texts(r)).toEqual(['Test', 'Isolate', 'Swap board']);
    expect(texts(await c.req('GET', `/api/jobs/${job.id}/tasks`))).toEqual([
      'Test',
      'Isolate',
      'Swap board',
    ]);
    // Move Up / Move Down still work on the new order.
    const up = await c.req('PATCH', `/api/tasks/${b}`, { move: 'up' });
    expect(texts(up)).toEqual(['Test', 'Swap board', 'Isolate']);

    // Someone added an item on another phone: the old list is refused, nothing moves.
    await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'Label the board' });
    const stale = await c.req('PUT', `/api/jobs/${job.id}/tasks/order`, { ids: [a, b, t] });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('checklist_changed');
    expect(texts(await c.req('GET', `/api/jobs/${job.id}/tasks`))).toEqual([
      'Test',
      'Swap board',
      'Isolate',
      'Label the board',
    ]);
    const dup = await c.req('PUT', `/api/jobs/${job.id}/tasks/order`, { ids: [a, a, b, t] });
    expect(dup.status).toBe(422);
  });

  it('anyone working on the job may reorder; accountants and other businesses may not', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Board' })).body;
    const ids = (
      (await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'One\nTwo' })).body as {
        id: string;
      }[]
    ).map((x) => x.id);
    const staffEmail = await addMember(c.tenantId, 'staff');
    const [u] = await adminSql<{ id: string }[]>`SELECT id FROM users WHERE email = ${staffEmail}`;
    const staff = await clientFor(staffEmail, { tenantId: c.tenantId, userId: u!.id });
    const ok = await staff.req('PUT', `/api/jobs/${job.id}/tasks/order`, {
      ids: [...ids].reverse(),
    });
    expect(ok.status).toBe(200);
    const acc = await clientFor(await addMember(c.tenantId, 'accountant'), c);
    expect((await acc.req('PUT', `/api/jobs/${job.id}/tasks/order`, { ids })).status).toBe(403);
    const other = await client();
    expect(
      [403, 404].includes(
        (await other.req('PUT', `/api/jobs/${job.id}/tasks/order`, { ids })).status,
      ),
    ).toBe(true);
  });
});
