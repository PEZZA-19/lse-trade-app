import { describe, expect, it } from 'vitest';
import { directionsUrl } from './maps';

describe('directionsUrl', () => {
  it('uses Apple Maps on an iPhone, with the lines joined', () => {
    expect(directionsUrl('1 Example Lane\nSark', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe(
      'https://maps.apple.com/?daddr=1%20Example%20Lane%2C%20Sark',
    );
  });
  it('uses Google Maps elsewhere', () => {
    expect(directionsUrl('1 Example Lane', 'Mozilla/5.0 (Linux; Android 14)')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=1%20Example%20Lane',
    );
  });
});
