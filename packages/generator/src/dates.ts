/** Date helpers on whole UTC days. No local time zone is ever used. */
const MS = 86_400_000;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function toDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / MS);
}
export function fromDay(day: number): string {
  return new Date(day * MS).toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  return fromDay(toDay(iso) + n);
}
export function daysBetween(a: string, b: string): number {
  return toDay(b) - toDay(a);
}
/** 03/14/2025 */
export function usDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}
/** March 14, 2025 */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${d}, ${y}`;
}
/** Every printed form of a date the generator may use. */
export function dateForms(iso: string): string[] {
  return [usDate(iso), longDate(iso)];
}
export function money(cents: number): string {
  const s = (cents / 100).toFixed(2);
  const [whole, frac] = s.split(".");
  return `$${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}
