import { describe, expect, it } from 'vitest';
import { crc32, makeZip, readStoredZip } from '../src/zip';

describe('zip', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });
  it('writes a zip that reads back, with UTF-8 names and the end record', () => {
    const z = makeZip(
      [
        { name: 'README.txt', data: 'Hello' },
        { name: 'café/jobs.csv', data: 'a,b\r\n1,2\r\n' },
      ],
      new Date(2026, 11, 9, 11, 30, 0),
    );
    expect([z[0], z[1], z[2], z[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const end = new DataView(z.buffer, z.length - 22);
    expect(end.getUint32(0, true)).toBe(0x06054b50);
    expect(end.getUint16(10, true)).toBe(2);
    const back = readStoredZip(z).map((e) => [
      e.name,
      new TextDecoder().decode(e.data as Uint8Array),
    ]);
    expect(back).toEqual([
      ['README.txt', 'Hello'],
      ['café/jobs.csv', 'a,b\r\n1,2\r\n'],
    ]);
  });
});
