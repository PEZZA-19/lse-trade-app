import { describe, expect, it } from 'vitest';
import { addMember, adminSql } from './helpers';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';

async function member(c: Client, role: 'staff' | 'subcontractor' | 'accountant') {
  const email = await addMember(c.tenantId, role);
  const [u] = await adminSql<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
  return { id: u!.id, client: () => clientFor(email, { tenantId: c.tenantId, userId: u!.id }) };
}

describe('editing a customer, their sites and contacts', () => {
  it('saves the changed fields and refuses a stale If-Match with the current copy', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const r = await c.req(
      'PATCH',
      `/api/customers/${cust.id}`,
      { name: 'Seigneurie Farm Ltd', phone: '01481 000000', billingAddress: 'PO Box 1, Sark' },
      { 'if-match': String(cust.version) },
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      name: 'Seigneurie Farm Ltd',
      phone: '01481 000000',
      billingAddress: 'PO Box 1, Sark',
      email: 'farm@example.com',
    });
    expect(r.body.version).toBeGreaterThan(cust.version);
    // Someone else saved meanwhile: 409 with what's there now, and nothing changes.
    const stale = await c.req(
      'PATCH',
      `/api/customers/${cust.id}`,
      { name: 'Old copy' },
      { 'if-match': String(cust.version) },
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.current.name).toBe('Seigneurie Farm Ltd');
    // Clearing an optional field.
    const cleared = await c.req('PATCH', `/api/customers/${cust.id}`, { phone: '' });
    expect(cleared.body.phone).toBeNull();
    const missing = await c.req('PATCH', `/api/customers/${crypto.randomUUID()}`, { name: 'X' });
    expect(missing.status).toBe(404);
  });

  it('edits a site and a contact, and deletes a contact', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const site = cust.sites[0];
    const s = await c.req('PATCH', `/api/sites/${site.id}`, {
      label: 'Main barn',
      notes: 'Gate code 1234',
    });
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({
      label: 'Main barn',
      address: site.address,
      notes: 'Gate code 1234',
    });
    const p = await c.req('POST', `/api/customers/${cust.id}/contacts`, {
      name: 'Ann',
      role: 'site_contact',
    });
    expect(p.status).toBe(201);
    const e = await c.req('PATCH', `/api/contacts/${p.body.id}`, {
      name: 'Ann Le Page',
      phone: '07781 000000',
      siteId: site.id,
      role: 'bill_payer',
    });
    expect(e.status, JSON.stringify(e.body)).toBe(200);
    expect(e.body).toMatchObject({ name: 'Ann Le Page', siteId: site.id, role: 'bill_payer' });
    expect((await c.req('DELETE', `/api/contacts/${p.body.id}`)).status).toBe(204);
    expect((await c.req('GET', `/api/customers/${cust.id}`)).body.contacts).toHaveLength(0);
  });

  it('field workers change details but not markup; accountants and subcontractors change nothing', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const field = await member(c, 'staff');
    await c.req('PUT', `/api/team/${field.id}/access`, { isAdmin: false, areas: [] });
    const f = await field.client();
    expect(
      (await f.req('PATCH', `/api/customers/${cust.id}`, { phone: '01481 111111' })).status,
    ).toBe(200);
    const markup = await f.req('PATCH', `/api/customers/${cust.id}`, { markupBp: 12500 });
    expect(markup.status).toBe(403);
    // Office staff (they see prices) may set it.
    const office = await (await member(c, 'staff')).client();
    const ok = await office.req('PATCH', `/api/customers/${cust.id}`, { markupBp: 12500 });
    expect(ok.status).toBe(200);
    expect(ok.body.markupBp).toBe(12500);

    for (const role of ['accountant', 'subcontractor'] as const) {
      const m = await (await member(c, role)).client();
      expect((await m.req('PATCH', `/api/customers/${cust.id}`, { name: 'No' })).status, role).toBe(
        403,
      );
      expect(
        (await m.req('PATCH', `/api/sites/${cust.sites[0].id}`, { label: 'No' })).status,
        role,
      ).toBe(403);
      expect(
        (await m.req('POST', `/api/customers/${cust.id}/contacts`, { name: 'No' })).status,
        role,
      ).toBe(403);
    }
    const after = (await c.req('GET', `/api/customers/${cust.id}`)).body;
    expect(after).toMatchObject({
      name: 'Seigneurie Farm',
      phone: '01481 111111',
      markupBp: 12500,
    });
  });
});

describe('editing a job', () => {
  it('owner and staff change the title, description, site and place; others only the stage', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const other = await c.req('POST', `/api/customers/${cust.id}/sites`, {
      address: 'Le Port, Sark',
    });
    const j = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Rewire' })).body;
    const r = await c.req(
      'PATCH',
      `/api/jobs/${j.id}`,
      {
        title: 'Rewire barn',
        description: 'Two circuits',
        siteId: other.body.id,
        placeOfWork: 'guernsey',
      },
      { 'if-match': String(j.version) },
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      title: 'Rewire barn',
      description: 'Two circuits',
      siteId: other.body.id,
      placeOfWork: 'guernsey',
    });
    expect(r.body.site.address).toBe('Le Port, Sark');
    // Another customer's site is refused.
    const elsewhere = await seedCustomer(c, { name: 'Other Farm' });
    const bad = await c.req('PATCH', `/api/jobs/${j.id}`, { siteId: elsewhere.sites[0].id });
    expect(bad.status).toBe(422);

    for (const role of ['accountant', 'subcontractor'] as const) {
      const m = await member(c, role);
      if (role === 'subcontractor')
        await c.req('POST', `/api/jobs/${j.id}/assignees`, { userId: m.id });
      const s = await m.client();
      const refused = await s.req('PATCH', `/api/jobs/${j.id}`, { title: 'Changed' });
      expect(refused.status, role).toBe(403);
      const stage = await s.req('PATCH', `/api/jobs/${j.id}`, { stageKey: 'in_progress' });
      expect(stage.status, `${role} stage ${JSON.stringify(stage.body)}`).toBe(200);
    }
    expect((await c.req('GET', `/api/jobs/${j.id}`)).body.title).toBe('Rewire barn');
  });
});

describe('sites and contacts added offline (replayed with the same key)', () => {
  it('adds each once, however many times the queued request is sent', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    for (const [path, body] of [
      ['sites', { address: 'Le Port, Sark', label: 'Boat shed' }],
      ['contacts', { name: 'Jo New', role: 'site_contact' }],
    ] as const) {
      const headers = { 'idempotency-key': `offline-${crypto.randomUUID()}` };
      const first = await c.req('POST', `/api/customers/${cust.id}/${path}`, body, headers);
      expect(first.status, path).toBe(201);
      const again = await c.req('POST', `/api/customers/${cust.id}/${path}`, body, headers);
      expect(again.status, path).toBe(201);
      expect(again.headers.get('idempotent-replayed'), path).toBe('true');
      expect(again.body).toEqual(first.body);
    }
    const after = (await c.req('GET', `/api/customers/${cust.id}`)).body;
    expect(after.sites.filter((s: { label: string }) => s.label === 'Boat shed')).toHaveLength(1);
    expect(after.contacts.filter((p: { name: string }) => p.name === 'Jo New')).toHaveLength(1);
  });
});

describe('finding a customer', () => {
  it('by a site address or name, or a contact’s name, as well as their own details', async () => {
    const c = await client();
    const stamp = crypto.randomUUID().slice(0, 8);
    const made = await c.req('POST', '/api/customers', {
      name: `Search ${stamp}`,
      sites: [{ address: `Rue ${stamp} Mill, Sark`, label: `Barn${stamp}` }],
      contacts: [{ name: `Tenant${stamp} Le Feuvre`, role: 'site_contact' }],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    for (const q of [`Rue ${stamp}`, `Barn${stamp}`, `Tenant${stamp}`, `Search ${stamp}`]) {
      const r = await c.req('GET', `/api/customers?q=${encodeURIComponent(q)}`);
      expect(
        r.body.items.map((x: { id: string }) => x.id),
        q,
      ).toEqual([made.body.id]);
    }
    const none = await c.req('GET', `/api/customers?q=${encodeURIComponent(`zz${stamp}`)}`);
    expect(none.body.items).toHaveLength(0);
  });
});

describe('archiving a customer', () => {
  it('hides them from the list and search, keeps everything, and restores', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const inList = async (archived?: boolean) =>
      (
        await c.req(
          'GET',
          `/api/customers?q=${encodeURIComponent(cust.name)}${archived ? '&archived=true' : ''}`,
        )
      ).body.items.some((x: { id: string }) => x.id === cust.id);
    expect(await inList()).toBe(true);
    const a = await c.req('POST', `/api/customers/${cust.id}/archive`);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.archivedAt).toBeTruthy();
    expect(await inList()).toBe(false);
    expect(await inList(true)).toBe(true);
    // Still opens, with their sites.
    const open = await c.req('GET', `/api/customers/${cust.id}`);
    expect(open.status).toBe(200);
    expect(open.body.sites.length).toBe(cust.sites.length);
    // Archiving twice is harmless.
    expect((await c.req('POST', `/api/customers/${cust.id}/archive`)).status).toBe(200);
    const r = await c.req('POST', `/api/customers/${cust.id}/restore`);
    expect(r.body.archivedAt).toBeNull();
    expect(await inList()).toBe(true);
  });

  it('is refused for the accountant and subcontractors', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    for (const role of ['accountant', 'subcontractor'] as const) {
      const m = await member(c, role);
      const r = await (await m.client()).req('POST', `/api/customers/${cust.id}/archive`);
      expect(r.status, role).toBe(403);
    }
  });
});

describe('correcting a note', () => {
  it('lets the writer change it (marked edited), but nobody else, not even the owner', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Notes' })).body;
    const staff = await member(c, 'staff');
    const s = await staff.client();
    const added = await s.req('POST', `/api/jobs/${job.id}/notes`, { body: 'Key under the mat' });
    expect(added.status).toBe(201);
    const note = added.body[0];
    expect(note.editedAt).toBeNull();

    const fixed = await s.req('PATCH', `/api/notes/${note.id}`, { body: 'Key in the shed' });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    expect(fixed.body[0]).toMatchObject({ body: 'Key in the shed' });
    expect(fixed.body[0].editedAt).toBeTruthy();

    const owner = await c.req('PATCH', `/api/notes/${note.id}`, { body: 'Owner wording' });
    expect(owner.status).toBe(403);
    const empty = await s.req('PATCH', `/api/notes/${note.id}`, { body: '' });
    expect(empty.status).toBe(422);
  });
});

describe('my time', () => {
  it('lists only my own entries in the range, with minutes and no money', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Time' })).body;
    const sub = await member(c, 'subcontractor');
    await c.req('POST', `/api/jobs/${job.id}/assignees`, { userId: sub.id });
    const s = await sub.client();
    const at = (h: number) => new Date(Date.UTC(2026, 10, 3, h)).toISOString();
    const mine = await s.req('POST', `/api/jobs/${job.id}/timesheets`, {
      startedAt: at(9),
      endedAt: at(11),
      note: 'First fix',
    });
    expect(mine.status, JSON.stringify(mine.body)).toBe(201);
    await c.req('POST', `/api/jobs/${job.id}/timesheets`, { startedAt: at(9), endedAt: at(10) });
    const r = await s.req(
      'GET',
      `/api/my-time?from=${encodeURIComponent(at(0))}&to=${encodeURIComponent(at(23))}`,
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({
      jobId: job.id,
      jobTitle: 'Time',
      minutes: 120,
      note: 'First fix',
      source: 'manual',
    });
    expect(JSON.stringify(r.body)).not.toMatch(/Pence/);
    const outside = await s.req(
      'GET',
      `/api/my-time?from=${encodeURIComponent(at(12))}&to=${encodeURIComponent(at(23))}`,
    );
    expect(outside.body).toHaveLength(0);
    expect((await s.req('GET', '/api/my-time?from=x&to=y')).status).toBe(422);
  });
});

describe('jobs: Mine', () => {
  it('lists only active jobs I am assigned to', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const staff = await member(c, 'staff');
    const a = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Mine A' })).body;
    const b = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Not mine' })).body;
    expect(
      (await c.req('POST', `/api/jobs/${a.id}/assignees`, { userId: staff.id })).status,
    ).toBeLessThan(300);
    const s = await staff.client();
    const r = await s.req('GET', '/api/jobs?mine=true&active=true&limit=200');
    const ids = r.body.items.map((j: { id: string }) => j.id);
    expect(ids).toContain(a.id);
    expect(ids).not.toContain(b.id);
  });
});

describe('Team Time', () => {
  it('shows the owner everyone’s hours, clipped to the range; others are refused', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Team' })).body;
    const sub = await member(c, 'subcontractor');
    const staff = await member(c, 'staff');
    await c.req('POST', `/api/jobs/${job.id}/assignees`, { userId: sub.id });
    const at = (d: number, h: number) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
    const s = await sub.client();
    // 3 h on the 3rd, and an overnight 22:00–02:00 from the 4th into the 5th.
    await s.req('POST', `/api/jobs/${job.id}/timesheets`, {
      startedAt: at(3, 8),
      endedAt: at(3, 11),
    });
    await s.req('POST', `/api/jobs/${job.id}/timesheets`, {
      startedAt: at(4, 22),
      endedAt: at(5, 2),
    });
    const range = `from=${encodeURIComponent(at(3, 0))}&to=${encodeURIComponent(at(5, 0))}`;

    const team = await c.req('GET', `/api/team-time?${range}`);
    expect(team.status, JSON.stringify(team.body)).toBe(200);
    const byId = Object.fromEntries(
      team.body.map((t: { userId: string; minutes: number }) => [t.userId, t.minutes]),
    );
    expect(byId[sub.id]).toBe(180 + 120); // only the part before midnight on the 4th counts
    expect(byId[staff.id]).toBe(0);
    expect(byId[c.userId]).toBe(0);

    const entries = await c.req('GET', `/api/my-time?${range}&userId=${sub.id}`);
    expect(entries.status).toBe(200);
    expect(entries.body).toHaveLength(2);

    // Office staff (Accounts access by default) see them too; subcontractors only their own.
    const st = await staff.client();
    expect((await st.req('GET', `/api/team-time?${range}`)).status).toBe(200);
    expect((await s.req('GET', `/api/team-time?${range}`)).status).toBe(403);
    expect((await s.req('GET', `/api/my-time?${range}&userId=${staff.id}`)).status).toBe(403);
    expect((await s.req('GET', `/api/my-time?${range}&userId=${sub.id}`)).status).toBe(200);
    expect((await c.req('GET', `/api/my-time?${range}&userId=nope`)).status).toBe(404);
  });
});

describe('job lists: next appointment', () => {
  it('carries the start of the next appointment still to come', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Next' })).body;
    const day = (d: number, h: number) =>
      new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 11) +
      `${String(h).padStart(2, '0')}:00:00.000Z`;
    await c.req('POST', `/api/jobs/${job.id}/appointments`, {
      startsAt: day(-3, 9),
      endsAt: day(-3, 10),
    });
    await c.req('POST', `/api/jobs/${job.id}/appointments`, {
      startsAt: day(5, 9),
      endsAt: day(5, 10),
    });
    await c.req('POST', `/api/jobs/${job.id}/appointments`, {
      startsAt: day(2, 14),
      endsAt: day(2, 15),
    });
    const r = await c.req('GET', `/api/jobs?q=Next&limit=200`);
    const row = r.body.items.find((j: { id: string }) => j.id === job.id);
    expect(row.nextAppointmentAt).toBe(day(2, 14));
    const none = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'None' })).body;
    expect(none.nextAppointmentAt).toBeNull();
  });
});
