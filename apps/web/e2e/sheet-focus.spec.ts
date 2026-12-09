import { expect, test } from '@playwright/test';

// Typing in a sheet must stay in the field being typed in. The sheet used to re-run its
// "focus the first field" step on every keystroke (its close handler changed each render),
// so after one character the rest went into the first field (seen as a phone number in a
// contact's name). Typed key by key here, the way a person types.
test('typing in a sheet’s second field stays in that field', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `Focus ${Date.now()}`,
        contacts: [{ name: 'Pat Focus', role: 'site_contact' }],
      },
      headers,
    })
  ).json();
  await page.goto(`/customers/${cust.id}`);
  await page.getByRole('button', { name: 'Add contact' }).click();
  let sheet = page.getByRole('dialog', { name: 'New Contact' });
  await expect(sheet.getByLabel('Name')).toBeFocused();
  await sheet.getByLabel('Name').pressSequentially('Jo New');
  await sheet.getByLabel('Phone').click();
  await sheet.getByLabel('Phone').pressSequentially('07781 000111', { delay: 20 });
  await expect(sheet.getByLabel('Name')).toHaveValue('Jo New');
  await expect(sheet.getByLabel('Phone')).toHaveValue('07781 000111');
  await expect(sheet.getByLabel('Phone')).toBeFocused();
  await sheet.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /Pat Focus/ }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Contact' });
  await sheet.getByLabel('Phone').click();
  await sheet.getByLabel('Phone').pressSequentially('07781 222333', { delay: 20 });
  await expect(sheet.getByLabel('Name')).toHaveValue('Pat Focus');
  await expect(sheet.getByLabel('Phone')).toHaveValue('07781 222333');
});
