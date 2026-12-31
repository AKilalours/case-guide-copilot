/**
 * Generic readers for dates and amounts printed in common formats. Used to check citations on documents
 * read by a source profile or by the model fallback. Documents read by the built-in rules keep the
 * exact PR B checks, so their results cannot change.
 */

const MON3 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const monthOf = (s: string) => {
  const i = MON3.indexOf(s.slice(0, 3).toLowerCase());
  return i < 0 ? undefined : i + 1;
};
const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
function iso(y: number, m: number, d: number): string | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return undefined;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const MONTH_WORD = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATE_PATTERNS: [RegExp, (m: RegExpExecArray) => string | undefined][] = [
  // 2025-04-02
  [/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (m) => iso(Number(m[1]), Number(m[2]), Number(m[3]))],
  // 04/02/2025, 4/2/25 (US order)
  [/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d/])/g, (m) => iso(fullYear(m[3]!), Number(m[1]), Number(m[2]))],
  // 02.04.2025 (day first)
  [/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\d.])/g, (m) => iso(Number(m[3]), Number(m[2]), Number(m[1]))],
  // 02-Apr-2025, 2 Apr 2025, 2 April 2025
  [new RegExp(`(?<!\\d)(\\d{1,2})[- ]${MONTH_WORD}\\.?[- ](\\d{4})(?!\\d)`, "gi"), (m) => iso(Number(m[3]), monthOf(m[2]!)!, Number(m[1]))],
  // Apr 2, 2025, April 2, 2025
  [new RegExp(`${MONTH_WORD}\\.? (\\d{1,2}),? (\\d{4})(?!\\d)`, "gi"), (m) => iso(Number(m[3]), monthOf(m[1]!)!, Number(m[2]))],
];

export interface FoundDate {
  iso: string;
  index: number;
  raw: string;
}

/** Every date on a line, in order of position. */
export function findDates(line: string): FoundDate[] {
  const out: FoundDate[] = [];
  for (const [re, f] of DATE_PATTERNS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      const v = f(m as RegExpExecArray);
      if (v) out.push({ iso: v, index: m.index!, raw: m[0] });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

export const datesOn = (line: string) => new Set(findDates(line).map((d) => d.iso));

export interface FoundMoney {
  cents: number;
  index: number;
}

/**
 * Every amount on a line with two decimals: $1,450.00, 1,450.00, USD 1450.00, 1450.00 USD.
 * Whole numbers only: 1,450.00 is never read inside 11,450.00, and parts of dates are not amounts.
 */
export function findMoney(line: string): FoundMoney[] {
  const out: FoundMoney[] = [];
  for (const m of line.matchAll(/(?<![\d.,])(?:\$\s?|USD\s?)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.]|\.\d)/g)) {
    out.push({ cents: Number(m[1]!.replace(/,/g, "")) * 100 + Number(m[2]), index: m.index! });
  }
  return out;
}
export const amountsOn = (line: string) => new Set(findMoney(line).map((m) => m.cents));
export const lastAmount = (line: string) => findMoney(line).at(-1)?.cents;
