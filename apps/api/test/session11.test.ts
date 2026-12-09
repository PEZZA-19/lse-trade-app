import { describe, expect, it } from 'vitest';
import { client, clientFor, seedCustomer } from './api-helpers';
import { addMember } from './helpers';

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
