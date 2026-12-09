import { describe, expect, it } from 'vitest';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';
import { addMember, adminSql } from './helpers';

const NOW = Date.now();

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

describe('Stop double bookings (S1)', () => {
  // One fixed 'now' per file: two times taken a millisecond apart made durations flaky.
  const h = (hours: number) => new Date(NOW + hours * 3600_000).toISOString();
  async function job(c: Client, title: string) {
    const cust = await seedCustomer(c);
    return (await c.req('POST', '/api/jobs', { customerId: cust.id, title })).body;
  }

  it('is off until the owner turns it on; then overlaps for the same person are refused', async () => {
    const c = await client();
    expect((await c.req('GET', '/api/settings')).body.stopDoubleBooking).toBe(false);
    const a = await job(c, 'Barn lights');
    const b = await job(c, 'Shed socket');
    const first = await c.req('POST', `/api/jobs/${a.id}/appointments`, {
      startsAt: h(1),
      endsAt: h(3),
      userId: c.userId,
    });
    expect(first.status).toBe(201);
    // Off: an overlap is allowed (Q50), as before.
    const overlapOff = await c.req('POST', `/api/jobs/${b.id}/appointments`, {
      startsAt: h(2),
      endsAt: h(4),
      userId: c.userId,
    });
    expect(overlapOff.status).toBe(201);
    const allowed = overlapOff.body.appointments[0].id;

    const on = await c.req('PATCH', '/api/settings', { stopDoubleBooking: true });
    expect(on.status).toBe(200);
    expect(on.body.stopDoubleBooking).toBe(true);

    const refused = await c.req('POST', `/api/jobs/${b.id}/appointments`, {
      startsAt: h(2.5),
      endsAt: h(5),
      userId: c.userId,
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('double_booking');
    expect(refused.body.error.message).toMatch(/^Double booking: Test Owner is already booked on /);
    // Touching end to start is fine; unassigned bookings never clash.
    expect(
      (
        await c.req('POST', `/api/jobs/${b.id}/appointments`, {
          startsAt: h(4),
          endsAt: h(5),
          userId: c.userId,
        })
      ).status,
    ).toBe(201);
    expect(
      (await c.req('POST', `/api/jobs/${b.id}/appointments`, { startsAt: h(1), endsAt: h(2) }))
        .status,
    ).toBe(201);
    // Moving a booking onto another is refused; moving it within its own time is fine.
    expect(
      (
        await c.req('PATCH', `/api/appointments/${allowed}`, {
          startsAt: h(0.5),
          endsAt: h(1.5),
        })
      ).status,
    ).toBe(409);
    const own = first.body.appointments[0].id;
    expect(
      (await c.req('PATCH', `/api/appointments/${own}`, { startsAt: h(1), endsAt: h(1.5) })).status,
    ).toBe(200);
  });

  it('only the owner can turn it on', async () => {
    const c = await client();
    const staff = await clientFor(await addMember(c.tenantId, 'staff'), c);
    expect((await staff.req('PATCH', '/api/settings', { stopDoubleBooking: true })).status).toBe(
      403,
    );
  });
});

describe('import customers from a spreadsheet (S7)', () => {
  it('previews without changing anything, then adds only the new ones', async () => {
    const c = await client();
    await c.req('POST', '/api/customers', { name: 'Demo Farm Ltd', email: 'farm@example.test' });
    const rows = [
      { row: 2, name: 'demo  farm LTD', email: null },
      { row: 3, name: 'Other Name', email: 'FARM@example.test' },
      { row: 4, name: 'Anne Le Page', email: 'anne@example.test', phone: '01481 000001' },
      { row: 5, name: 'Anne le page', email: null },
      { row: 6, name: 'Bob Tester', email: 'not-an-email' },
      { row: 7, name: 'Cara Demo', billingAddress: '1 Demo Lane\nLittle Sark' },
    ];
    const preview = await c.req('POST', '/api/customers/import', { rows });
    expect(preview.status).toBe(200);
    expect(preview.body.applied).toBe(false);
    expect(preview.body.added).toEqual([
      { row: 4, name: 'Anne Le Page' },
      { row: 7, name: 'Cara Demo' },
    ]);
    expect(
      preview.body.skipped.map((s: { row: number; reason: string }) => [s.row, s.reason]),
    ).toEqual([
      [2, 'Already in the app: Demo Farm Ltd'],
      [3, 'Same email as Demo Farm Ltd, already in the app'],
      [5, 'Same name as line 4'],
      [6, 'Enter a valid email'],
    ]);
    expect((await c.req('GET', '/api/customers')).body.total).toBe(1);

    const done = await c.req('POST', '/api/customers/import', { rows, dryRun: false });
    expect(done.body.applied).toBe(true);
    const list = (await c.req('GET', '/api/customers')).body;
    expect(list.total).toBe(3);
    expect(list.items.map((x: { name: string }) => x.name).sort()).toEqual([
      'Anne Le Page',
      'Cara Demo',
      'Demo Farm Ltd',
    ]);
    // Running the same file again adds nothing.
    const again = await c.req('POST', '/api/customers/import', { rows, dryRun: false });
    expect(again.body.added).toEqual([]);
  });

  it('is for the owner only', async () => {
    const c = await client();
    const staff = await clientFor(await addMember(c.tenantId, 'staff'), c);
    const r = await staff.req('POST', '/api/customers/import', { rows: [{ row: 2, name: 'X' }] });
    expect(r.status).toBe(403);
  });
});

describe('booking rules for everyone who books', () => {
  it('staff can read whether double bookings are stopped', async () => {
    const c = await client();
    const staff = await clientFor(await addMember(c.tenantId, 'staff'), c);
    expect((await staff.req('GET', '/api/schedule-rules')).body).toEqual({
      stopDoubleBooking: false,
    });
    await c.req('PATCH', '/api/settings', { stopDoubleBooking: true });
    expect((await staff.req('GET', '/api/schedule-rules')).body.stopDoubleBooking).toBe(true);
  });
});

describe('stock levels on price list items (S2)', () => {
  it('are untracked until set; set, low-stock checked, cleared; other fields left alone', async () => {
    const c = await client();
    const made = await c.req('POST', '/api/price-list', {
      code: 'STK-1',
      description: 'Example 20A MCB',
      unit: 'each',
      unitCostPence: 450,
    });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body.stockQtyMilli).toBeNull();
    expect(made.body.reorderAtMilli).toBeNull();

    const set = await c.req('PATCH', '/api/price-list/' + id, {
      stockQtyMilli: 6000,
      reorderAtMilli: 5000,
    });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({
      stockQtyMilli: 6000,
      reorderAtMilli: 5000,
      unitCostPence: 450,
    });
    // A stock change isn't a price change: no new price history line.
    expect(set.body.history).toHaveLength(1);

    const used = await c.req('PATCH', '/api/price-list/' + id, { stockQtyMilli: 4000 });
    expect(used.body).toMatchObject({ stockQtyMilli: 4000, reorderAtMilli: 5000 });
    const list = (await c.req('GET', '/api/price-list?q=STK-1')).body;
    expect(list[0]).toMatchObject({ id, stockQtyMilli: 4000, reorderAtMilli: 5000 });

    const bad = await c.req('PATCH', '/api/price-list/' + id, { stockQtyMilli: -1000 });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.fields.stockQtyMilli).toBeTruthy();

    const off = await c.req('PATCH', '/api/price-list/' + id, {
      stockQtyMilli: null,
      reorderAtMilli: null,
    });
    expect(off.body).toMatchObject({
      stockQtyMilli: null,
      reorderAtMilli: null,
      description: 'Example 20A MCB',
    });
  });

  it('only the owner changes them', async () => {
    const c = await client();
    const made = await c.req('POST', '/api/price-list', {
      description: 'Example junction box',
      unit: 'each',
      unitCostPence: 120,
    });
    const acc = await clientFor(await addMember(c.tenantId, 'accountant'), c);
    expect(
      (await acc.req('PATCH', '/api/price-list/' + made.body.id, { stockQtyMilli: 1000 })).status,
    ).toBe(403);
  });
});
