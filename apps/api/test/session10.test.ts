import { describe, expect, it } from 'vitest';
import { addMember, adminSql } from './helpers';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';

async function member(c: Client, role: 'staff' | 'subcontractor' | 'accountant') {
  const email = await addMember(c.tenantId, role);
  const [u] = await adminSql<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
  return { id: u!.id, client: () => clientFor(email, { tenantId: c.tenantId, userId: u!.id }) };
}

describe('job checklist', () => {
  it('adds pasted lines as tasks in order, ticks with who did it, once per offline resend', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Board' })).body;
    const add = await c.req(
      'POST',
      `/api/jobs/${job.id}/tasks`,
      { text: '- Isolate supply\n\n2) Swap the board\n[ ] Test and certify' },
      { 'idempotency-key': 'task-key-0001' },
    );
    expect(add.status).toBe(201);
    expect(add.body.map((t: { text: string }) => t.text)).toEqual([
      'Isolate supply',
      'Swap the board',
      'Test and certify',
    ]);
    // The same send again (from the outbox) adds nothing.
    await c.req(
      'POST',
      `/api/jobs/${job.id}/tasks`,
      { text: '- Isolate supply\n\n2) Swap the board\n[ ] Test and certify' },
      { 'idempotency-key': 'task-key-0001' },
    );
    expect((await c.req('GET', `/api/jobs/${job.id}/tasks`)).body).toHaveLength(3);

    const first = add.body[0];
    const ticked = await c.req('PATCH', `/api/tasks/${first.id}`, { done: true });
    expect(ticked.body[0]).toMatchObject({ doneByName: 'Test Owner' });
    expect(ticked.body[0].doneAt).toBeTruthy();
    // Ticking again changes nothing (an offline tick sent twice).
    const again = await c.req('PATCH', `/api/tasks/${first.id}`, { done: true });
    expect(again.body[0].doneAt).toBe(ticked.body[0].doneAt);
    const unticked = await c.req('PATCH', `/api/tasks/${first.id}`, { done: false });
    expect(unticked.body[0]).toMatchObject({ doneAt: null, doneByName: null });

    const moved = await c.req('PATCH', `/api/tasks/${add.body[2].id}`, { move: 'up' });
    expect(moved.body.map((t: { text: string }) => t.text)).toEqual([
      'Isolate supply',
      'Test and certify',
      'Swap the board',
    ]);
    // The top item can't go higher: nothing changes.
    const top = await c.req('PATCH', `/api/tasks/${add.body[0].id}`, { move: 'up' });
    expect(top.body[0].text).toBe('Isolate supply');
    const more = await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'Label circuits' });
    expect(more.body.at(-1)).toMatchObject({ text: 'Label circuits', position: 3 });
    expect((await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: '  \n ' })).status).toBe(422);
    const listed = (await c.req('GET', '/api/jobs?q=Board&limit=200')).body.items.find(
      (j: { id: string }) => j.id === job.id,
    );
    expect(listed).toMatchObject({ tasksTotal: 4, tasksDone: 0 });
  });

  it('staff tick and add; only the writer or the owner rewords or removes; accountants read only', async () => {
    const c = await client();
    const cust = await seedCustomer(c);
    const job = (await c.req('POST', '/api/jobs', { customerId: cust.id, title: 'Checks' })).body;
    const [task] = (await c.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'Owner task' })).body;
    const staff = await (await member(c, 'staff')).client();
    expect((await staff.req('PATCH', `/api/tasks/${task.id}`, { done: true })).status).toBe(200);
    expect((await staff.req('PATCH', `/api/tasks/${task.id}`, { text: 'Changed' })).status).toBe(
      403,
    );
    expect((await staff.req('DELETE', `/api/tasks/${task.id}`)).status).toBe(403);
    const mine = (await staff.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'Staff task' }))
      .body;
    const own = mine.find((t: { text: string }) => t.text === 'Staff task');
    expect(
      (await staff.req('PATCH', `/api/tasks/${own.id}`, { text: 'Staff task (edited)' })).status,
    ).toBe(200);
    expect((await c.req('DELETE', `/api/tasks/${own.id}`)).body).toHaveLength(1);

    const acc = await (await member(c, 'accountant')).client();
    expect((await acc.req('GET', `/api/jobs/${job.id}/tasks`)).status).toBe(200);
    expect((await acc.req('PATCH', `/api/tasks/${task.id}`, { done: false })).status).toBe(403);
    expect((await acc.req('POST', `/api/jobs/${job.id}/tasks`, { text: 'x' })).status).toBe(403);

    // Subcontractors tick too (they see the jobs they work on).
    const sub = await (await member(c, 'subcontractor')).client();
    expect((await sub.req('PATCH', `/api/tasks/${task.id}`, { done: false })).status).toBe(200);
  });
});

describe('saved checklists', () => {
  it('the owner saves them, everyone reads them; names must differ', async () => {
    const c = await client();
    expect((await c.req('GET', '/api/checklist-templates')).body).toEqual([]);
    const list = [
      { name: 'Consumer unit change', items: [' Isolate ', 'Swap the board', 'Test and certify'] },
      { name: 'PAT testing', items: ['Visual check', 'Test', 'Label'] },
    ];
    const saved = await c.req('PUT', '/api/checklist-templates', list);
    expect(saved.status).toBe(200);
    expect(saved.body[0].items[0]).toBe('Isolate');
    const staff = await (await member(c, 'staff')).client();
    expect((await staff.req('GET', '/api/checklist-templates')).body).toHaveLength(2);
    expect((await staff.req('PUT', '/api/checklist-templates', [])).status).toBe(403);
    const dup = await c.req('PUT', '/api/checklist-templates', [list[1], list[1]]);
    expect(dup.status).toBe(422);
  });
});
