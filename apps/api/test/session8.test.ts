import { describe, expect, it } from 'vitest';
import { addMember, adminSql } from './helpers';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';

const h = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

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
