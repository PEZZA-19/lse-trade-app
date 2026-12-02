/**
 * A directions link for an address: Apple Maps on iPhone and iPad (it opens the Maps app),
 * Google Maps everywhere else. Only the address is sent, and only when the link is tapped.
 */
export function directionsUrl(address: string, userAgent = navigator.userAgent): string {
  const q = encodeURIComponent(address.replace(/\s*\n\s*/g, ', ').trim());
  const apple = /iPhone|iPad|iPod|Macintosh.*Mobile/.test(userAgent);
  return apple
    ? `https://maps.apple.com/?daddr=${q}`
    : `https://www.google.com/maps/dir/?api=1&destination=${q}`;
}
