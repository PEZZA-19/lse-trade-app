import { describe, expect, it } from 'vitest';
import { addMember, adminSql } from './helpers';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';

// One fixed 'now' per file, so two times taken a millisecond apart can't skew a duration.
const NOW = Date.now();
const h = (hours: number) => new Date(NOW + hours * 3600_000).toISOString();

async function newJob(c: Client, title = 'Rewire') {
  const cust = await seedCustomer(c);
  return (await c.req('POST', '/api/jobs', { customerId: cust.id, title })).body;
}
async function member(c: Client, role: 'staff' | 'subcontractor') {
  const email = await addMember(c.tenantId, role);
  const [u] = await adminSql<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
  return {
    email,
    id: u!.id,
    client: () => clientFor(email, { tenantId: c.tenantId, userId: u!.id }),
  };
}

describe('drag to reorder job stages', () => {
  it('renumbers every stage in the order given (owner only)', async () => {
    const c = await client();
    const before = (await c.req('GET', '/api/job-stages')).body as { id: string; name: string }[];
    const ids = before.map((s) => s.id).reverse();
    const r = await c.req('PUT', '/api/job-stages/order', { ids });
    expect(r.status).toBe(200);
    expect(r.body.map((s: { id: string }) => s.id)).toEqual(ids);
    expect(r.body.map((s: { sortOrder: number }) => s.sortOrder)).toEqual(
      ids.map((_, i) => (i + 1) * 10),
    );
    const after = (await c.req('GET', '/api/job-stages')).body;
    expect(after.map((s: { name: string }) => s.name)).toEqual(before.map((s) => s.name).reverse());

    const staff = await (await member(c, 'staff')).client();
    const refused = await staff.req('PUT', '/api/job-stages/order', {
      ids: before.map((s) => s.id),
    });
    expect(refused.status).toBe(403);
  });

  it('refuses a list that misses a stage, repeats one or names another business’s', async () => {
    const c = await client();
    const other = await client();
    const ids = ((await c.req('GET', '/api/job-stages')).body as { id: string }[]).map((s) => s.id);
    const theirs = ((await other.req('GET', '/api/job-stages')).body as { id: string }[])[0]!.id;
    expect((await c.req('PUT', '/api/job-stages/order', { ids: ids.slice(1) })).status).toBe(409);
    expect(
      (await c.req('PUT', '/api/job-stages/order', { ids: [...ids.slice(1), ids[1]] })).status,
    ).toBe(422);
    const swapped = (
      await c.req('PUT', '/api/job-stages/order', { ids: [...ids.slice(1), theirs] })
    ).status;
    expect(swapped).toBe(409);
    // Nothing moved, and the other business's stages are untouched.
    const still = (await c.req('GET', '/api/job-stages')).body.map((s: { id: string }) => s.id);
    expect(still).toEqual(ids);
  });
});

describe('booking offline (replayed with the same Idempotency-Key)', () => {
  it('books once, however many times the queued request is sent', async () => {
    const c = await client();
    const j = await newJob(c);
    const body = { startsAt: h(1), endsAt: h(2), userId: c.userId };
    const headers = { 'idempotency-key': `offline-${crypto.randomUUID()}` };
    const first = await c.req('POST', `/api/jobs/${j.id}/appointments`, body, headers);
    expect(first.status).toBe(201);
    const again = await c.req('POST', `/api/jobs/${j.id}/appointments`, body, headers);
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    const job = (await c.req('GET', `/api/jobs/${j.id}`)).body;
    expect(job.appointments).toHaveLength(1);
    expect(job.stage.systemKey).toBe('scheduled');
    // Same key for a different booking is refused rather than silently ignored.
    const other = await c.req(
      'POST',
      `/api/jobs/${j.id}/appointments`,
      { ...body, endsAt: h(3) },
      headers,
    );
    expect(other.status).toBe(422);
  });

  it('assigning twice (a replay) keeps one assignee', async () => {
    const c = await client();
    const j = await newJob(c);
    await c.req('POST', `/api/jobs/${j.id}/assignees`, { userId: c.userId });
    const r = await c.req('POST', `/api/jobs/${j.id}/assignees`, { userId: c.userId });
    expect(r.status).toBe(200);
    expect(r.body.assignees).toHaveLength(1);
  });

  it('a subcontractor booking still never sees prices in the reply', async () => {
    const c = await client();
    const j = await newJob(c);
    const sub = await member(c, 'subcontractor');
    await c.req('POST', `/api/jobs/${j.id}/assignees`, { userId: sub.id });
    const s = await sub.client();
    const r = await s.req(
      'POST',
      `/api/jobs/${j.id}/appointments`,
      { startsAt: h(5), endsAt: h(6), userId: sub.id },
      { 'idempotency-key': `offline-${crypto.randomUUID()}` },
    );
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).not.toMatch(/(Pence|Bp)":\s*-?\d/);
  });
});

describe('time, materials, notes and photos added offline (replayed with the same key)', () => {
  const key = () => ({ 'idempotency-key': `offline-${crypto.randomUUID()}` });

  it('adds each once, however many times the queued request is sent', async () => {
    const c = await client();
    const j = await newJob(c);
    const time = { startedAt: h(-3), endedAt: h(-1), note: 'Second fix' };
    const line = {
      kind: 'material',
      description: '20A RCBO',
      qtyMilli: 2000,
      unitCostPence: 1240,
      unitSellPence: null,
    };
    for (const [path, body] of [
      ['timesheets', time],
      ['lines', line],
      ['notes', { body: 'Key under the mat' }],
      [
        'photos',
        {
          dataUrl:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          caption: 'Board',
        },
      ],
    ] as const) {
      const headers = key();
      const first = await c.req('POST', `/api/jobs/${j.id}/${path}`, body, headers);
      expect(first.status, path).toBe(201);
      const again = await c.req('POST', `/api/jobs/${j.id}/${path}`, body, headers);
      expect(again.status, path).toBe(201);
      expect(again.headers.get('idempotent-replayed'), path).toBe('true');
      expect(again.body).toEqual(first.body);
    }
    const job = (await c.req('GET', `/api/jobs/${j.id}`)).body;
    expect(job.timesheets).toHaveLength(1);
    expect(job.timesheets[0].minutes).toBe(120);
    expect(job.lines.filter((l: { source: string }) => l.source === 'manual')).toHaveLength(1);
    expect((await c.req('GET', `/api/jobs/${j.id}/notes`)).body).toHaveLength(1);
    expect((await c.req('GET', `/api/jobs/${j.id}/photos`)).body).toHaveLength(1);
  });

  it('a queued material from a subcontractor is still refused (no prices for them)', async () => {
    const c = await client();
    const j = await newJob(c);
    const sub = await member(c, 'subcontractor');
    await c.req('POST', `/api/jobs/${j.id}/assignees`, { userId: sub.id });
    const s = await sub.client();
    const line = { kind: 'material', description: 'Cable', qtyMilli: 1000, unitSellPence: 500 };
    const r = await s.req('POST', `/api/jobs/${j.id}/lines`, line, key());
    expect(r.status).toBe(403);
    // They can still log time and notes offline, and the reply has no prices.
    const t = await s.req(
      'POST',
      `/api/jobs/${j.id}/timesheets`,
      { startedAt: h(-2), endedAt: h(-1) },
      key(),
    );
    expect(t.status).toBe(201);
    expect(JSON.stringify(t.body)).not.toMatch(/(Pence|Bp)":\s*-?\d/);
    expect((await s.req('POST', `/api/jobs/${j.id}/notes`, { body: 'Done' }, key())).status).toBe(
      201,
    );
  });
});
