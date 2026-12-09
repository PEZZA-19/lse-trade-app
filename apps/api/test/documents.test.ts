import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { client, clientFor, seedCustomer, type Client } from './api-helpers';
import { addMember } from './helpers';

async function quoteAndJob(c: Client) {
  await c.req('PATCH', '/api/settings', {
    address: 'Unit 1, Demo Lane\nSark (fictional)',
    bankAccountName: 'Test Electrical',
    bankSortCode: '400000',
    bankAccountNumber: '12345678',
  });
  const cust = await seedCustomer(c, { billingAddress: 'La Seigneurie, Sark' });
  const q = (
    await c.req('POST', '/api/quotes', {
      customerId: cust.id,
      siteId: cust.sites[0].id,
      title: 'Barn rewire',
      lines: [
        { kind: 'labour', description: 'Install and test', qtyMilli: 8000 },
        {
          kind: 'material',
          description: 'Twin & earth 2.5mm (m)',
          qtyMilli: 50000,
          unitCostPence: 95,
        },
        { kind: 'carriage', description: 'Carriage', unitPricePence: 0 },
        {
          kind: 'material',
          description: 'Outside light',
          unitPricePence: 4000,
          optionLabel: 'Outside',
        },
      ],
    })
  ).body;
  return { cust, q };
}

async function pdf(c: Client, path: string) {
  const res = await c.session.request('GET', path);
  return { res, bytes: new Uint8Array(await res.arrayBuffer()) };
}

describe('documents', () => {
  it('lays out a quote with the business address from settings and options apart', async () => {
    const c = await client();
    const { q } = await quoteAndJob(c);
    const r = await c.req('GET', `/api/quotes/${q.id}/document`);
    expect(r.status).toBe(200);
    const d = r.body;
    expect(d.kind).toBe('quote');
    expect(d.number).toBe(q.number);
    expect(d.business.addressLines).toEqual(['Unit 1', 'Demo Lane', 'Sark (fictional)']);
    expect(d.billTo).toEqual({
      name: 'Seigneurie Farm',
      lines: ['La Seigneurie', 'Sark', 'farm@example.com'],
    });
    expect(d.siteLines).toEqual(['La Seigneurie', 'Sark']);
    expect(d.sections.map((s: { title: string }) => s.title)).toEqual([
      'Labour',
      'Materials',
      'Optional extra: Outside',
    ]);
    // Carriage is zero, so it isn't printed.
    expect(d.totals.map((t: { label: string }) => t.label)).toEqual([
      'Subtotal',
      'Total (without extras)',
    ]);
    expect(d.totals.at(-1).value).toBe('£422.00'); // £360 labour + 50 m × £1.24
  });

  it('serves PDFs without changing anything', async () => {
    const c = await client();
    const { q } = await quoteAndJob(c);
    const { res, bytes } = await pdf(c, `/api/quotes/${q.id}/pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain(
      encodeURIComponent(`Quote ${q.number}.pdf`),
    );
    expect(res.headers.get('cache-control')).toContain('no-store');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe(`Quote ${q.number}`);
    const after = await c.req('GET', `/api/quotes/${q.id}`);
    expect(after.body.status).toBe('draft');
    expect(after.body.version).toBe(q.version);
  });

  it('marks a draft invoice as a draft, then prints its number once approved', async () => {
    const c = await client();
    const { q } = await quoteAndJob(c);
    await c.req('POST', `/api/quotes/${q.id}/send`);
    await c.req('POST', `/api/quotes/${q.id}/accept`, { acceptedOptions: [] });
    const job = (await c.req('POST', `/api/quotes/${q.id}/convert`)).body;
    const inv = (
      await c.req('POST', `/api/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' })
    ).body;
    const draft = (await c.req('GET', `/api/invoices/${inv.id}/document`)).body;
    expect(draft.number).toBe('Draft');
    expect(draft.draftLabel).toMatch(/Draft/);
    expect(draft.payment.reference).toBe('INV Draft');
    const approved = await c.req('POST', `/api/invoices/${inv.id}/approve`, undefined, {
      'If-Match': String(inv.version),
    });
    expect(approved.status).toBe(200);
    const d = (await c.req('GET', `/api/invoices/${inv.id}/document`)).body;
    expect(d.number).toBe(job.number);
    expect(d.draftLabel).toBeNull();
    expect(d.payment).toMatchObject({ sortCode: '40-00-00', reference: `INV ${job.number}` });
    expect(d.meta.map((m: { label: string }) => m.label)).toEqual([
      'Invoice date',
      'Due date',
      'Job',
      'Quote',
    ]);
    expect(d.terms).toMatch(/5% per month/);
    const { res, bytes } = await pdf(c, `/api/invoices/${inv.id}/pdf`);
    expect(res.status).toBe(200);
    expect((await PDFDocument.load(bytes)).getTitle()).toBe(`Invoice ${job.number}`);
  });

  it("can't read another business's documents", async () => {
    const a = await client();
    const b = await client();
    const { q } = await quoteAndJob(a);
    expect((await b.req('GET', `/api/quotes/${q.id}/document`)).status).toBe(404);
    expect((await pdf(b, `/api/quotes/${q.id}/pdf`)).res.status).toBe(404);
  });
});

describe('business logo', () => {
  // 1x1 transparent PNG.
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  it('the owner sets a logo; it goes on documents; fakes and staff are refused', async () => {
    const c = await client();
    const fake = await c.req('PUT', '/api/settings/logo', {
      dataUrl: `data:image/png;base64,${btoa('<svg onload=alert(1)>')}`,
    });
    expect(fake.status).toBe(422);
    const ok = await c.req('PUT', '/api/settings/logo', { dataUrl: PNG });
    expect(ok.status).toBe(200);
    expect(ok.body.logoDataUrl).toBe(PNG);
    const { q } = await quoteAndJob(c);
    const d = (await c.req('GET', `/api/quotes/${q.id}/document`)).body;
    expect(d.business.logoDataUrl).toBe(PNG);
    const { res, bytes } = await pdf(c, `/api/quotes/${q.id}/pdf`);
    expect(res.status).toBe(200);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    const staff = await clientFor(await addMember(c.tenantId, 'staff'), c);
    expect((await staff.req('DELETE', '/api/settings/logo')).status).toBe(403);
    const gone = await c.req('DELETE', '/api/settings/logo');
    expect(gone.body.logoDataUrl).toBeNull();
  });
});

describe('customer statements', () => {
  it('lists the customer’s unpaid invoices with the total owed; staff without Accounts are refused', async () => {
    const c = await client();
    const { cust, q } = await quoteAndJob(c);
    await c.req('POST', `/api/quotes/${q.id}/send`);
    await c.req('POST', `/api/quotes/${q.id}/accept`, { acceptedOptions: [] });
    const job = (await c.req('POST', `/api/quotes/${q.id}/convert`)).body;
    const inv = (
      await c.req('POST', `/api/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' })
    ).body;
    // A draft isn't owed yet.
    const before = (await c.req('GET', `/api/invoices/statement/${cust.id}/document`)).body;
    expect(before.kind).toBe('statement');
    expect(before.jobTitle).toBe('Nothing owed');
    const approved = await c.req('POST', `/api/invoices/${inv.id}/approve`, undefined, {
      'if-match': `"${inv.version}"`,
    });
    expect(approved.status).toBe(200);
    const r = await c.req('GET', `/api/invoices/statement/${cust.id}/document`);
    expect(r.status).toBe(200);
    expect(r.body.sections[0].rows.map((x: { description: string }) => x.description)).toEqual([
      `Invoice ${approved.body.number}`,
    ]);
    expect(r.body.totals[0]).toMatchObject({
      label: 'Total owed',
      pence: approved.body.totalPence,
    });
    expect(r.body.payment.accountName).toBe('Test Electrical');
    const { res, bytes } = await pdf(c, `/api/invoices/statement/${cust.id}/pdf`);
    expect(res.status).toBe(200);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);

    const sub = await clientFor(await addMember(c.tenantId, 'subcontractor'), c);
    expect((await sub.req('GET', `/api/invoices/statement/${cust.id}/document`)).status).toBe(403);
    const missing = await c.req(
      'GET',
      '/api/invoices/statement/00000000-0000-4000-8000-000000000000/document',
    );
    expect(missing.status).toBe(404);
  });
});

describe('statements for everyone (Invoices › Statements)', () => {
  /** A customer with one approved (owed) invoice, or a draft only when `approve` is false. */
  async function owing(c: Client, name: string, approve = true) {
    // Approving needs the bank details that go on the invoice.
    await c.req('PATCH', '/api/settings', {
      bankAccountName: 'Test Electrical',
      bankSortCode: '400000',
      bankAccountNumber: '12345678',
    });
    const cust = await seedCustomer(c, { name });
    const q = (
      await c.req('POST', '/api/quotes', {
        customerId: cust.id,
        siteId: cust.sites[0].id,
        title: `Work for ${name}`,
        lines: [{ kind: 'labour', description: 'Install and test', qtyMilli: 2000 }],
      })
    ).body;
    await c.req('POST', `/api/quotes/${q.id}/send`);
    await c.req('POST', `/api/quotes/${q.id}/accept`, { acceptedOptions: [] });
    const job = (await c.req('POST', `/api/quotes/${q.id}/convert`)).body;
    const inv = (
      await c.req('POST', `/api/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' })
    ).body;
    if (!approve) return { cust, inv };
    const ok = await c.req('POST', `/api/invoices/${inv.id}/approve`, undefined, {
      'if-match': `"${inv.version}"`,
    });
    expect(ok.status).toBe(200);
    return { cust, inv: ok.body };
  }

  it('lists everyone who owes, by name; one PDF holds every statement; nothing owed says so', async () => {
    const c = await client();
    const none = await c.req('GET', '/api/invoices/statements/pdf');
    expect(none.status).toBe(422);
    expect((await c.req('GET', '/api/invoices/statements')).body).toEqual([]);

    const zed = await owing(c, 'Zed Farm');
    const abbey = await owing(c, 'Abbey Cottage');
    await owing(c, 'Draft Only', false);
    const r = await c.req('GET', '/api/invoices/statements');
    expect(r.status).toBe(200);
    expect(r.body).toEqual([
      {
        customerId: abbey.cust.id,
        customerName: 'Abbey Cottage',
        invoiceCount: 1,
        owedPence: abbey.inv.totalPence,
        overduePence: 0,
        oldestDueDate: abbey.inv.dueDate,
      },
      {
        customerId: zed.cust.id,
        customerName: 'Zed Farm',
        invoiceCount: 1,
        owedPence: zed.inv.totalPence,
        overduePence: 0,
        oldestDueDate: zed.inv.dueDate,
      },
    ]);
    // Each row's total matches that customer's own statement.
    const one = (await c.req('GET', `/api/invoices/statement/${zed.cust.id}/document`)).body;
    expect(one.totals[0].pence).toBe(r.body[1].owedPence);

    const docs = (await c.req('GET', '/api/invoices/statements/documents')).body;
    expect(docs.map((d: { billTo: { name: string } }) => d.billTo.name)).toEqual([
      'Abbey Cottage',
      'Zed Farm',
    ]);
    const { res, bytes } = await pdf(c, '/api/invoices/statements/pdf');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toMatch(/Statements%20\d{4}-\d{2}-\d{2}\.pdf/);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });

  it('only for people with Accounts access; another business’s customers never show', async () => {
    const c = await client();
    await owing(c, 'Mine Ltd');
    const other = await client();
    expect((await other.req('GET', '/api/invoices/statements')).body).toEqual([]);
    const sub = await clientFor(await addMember(c.tenantId, 'subcontractor'), c);
    for (const p of ['', '/documents', '/pdf'])
      expect((await sub.req('GET', `/api/invoices/statements${p}`)).status).toBe(403);
  });
});
