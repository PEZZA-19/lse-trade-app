import { describe, expect, it } from 'vitest';
import { customerRowsFromCsv, sameNameKey } from '../src/customerImport';

describe('customer import from a spreadsheet', () => {
  it('reads any column order and forgiving headers; joins name and address parts', () => {
    const csv = [
      'Surname,First Name,E-mail,Mobile,Telephone,Address Line 1,Town,Post Code,Company,Notes',
      'Le Page,Anne,ANNE@Example.test,07700 900001,01481 000001,"1 Rue de Haut",Little Sark,GY10 1AA,,Gate code 1234',
      ',,,,,,,,Demo Holiday Lets,',
    ].join('\r\n');
    const r = customerRowsFromCsv(csv);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      {
        row: 2,
        name: 'Anne Le Page',
        email: 'anne@example.test',
        phone: '01481 000001 / 07700 900001',
        billingAddress: '1 Rue de Haut\nLittle Sark\nGY10 1AA',
        notes: 'Gate code 1234',
      },
      {
        row: 3,
        name: 'Demo Holiday Lets',
        email: null,
        phone: null,
        billingAddress: null,
        notes: null,
      },
    ]);
  });

  it('keeps the company in the notes when a person is named', () => {
    const r = customerRowsFromCsv('Name,Company\nSam Smith,Demo Farm Ltd\n');
    expect(r.rows[0]).toMatchObject({ name: 'Sam Smith', notes: 'Company: Demo Farm Ltd' });
  });

  it('explains problems by line, and refuses a file with no name column', () => {
    const r = customerRowsFromCsv(
      'Name,Email\n,a@b.test\nBob,not-an-email\nCara,cara@example.test\n',
    );
    expect(r.errors).toEqual([
      { row: 2, message: 'No name' },
      { row: 3, message: '"not-an-email" isn\u2019t an email address' },
    ]);
    expect(r.rows.map((x) => x.name)).toEqual(['Cara']);
    expect(customerRowsFromCsv('Email,Phone\na@b.test,1\n').errors[0]!.message).toMatch(
      /Needs a "Name" column/,
    );
    expect(customerRowsFromCsv('').errors).toEqual([{ row: 1, message: 'The file is empty' }]);
  });

  it('compares names ignoring case and extra spaces', () => {
    expect(sameNameKey('  Demo   FARM ltd ')).toBe(sameNameKey('demo farm Ltd'));
  });
});
