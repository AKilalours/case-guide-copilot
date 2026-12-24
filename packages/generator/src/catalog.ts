/**
 * Code tables and invented names.
 * ICD-10-CM and CPT codes are real public code values so the sample data looks like real records.
 * Every person, facility and place name is invented.
 */

export type Side = "right" | "left";
export type Region = "neck" | "low_back" | "knee" | "shoulder" | "wrist" | "ankle" | "head";

export const LATERAL: ReadonlySet<Region> = new Set(["knee", "shoulder", "wrist", "ankle"]);

interface RegionInfo {
  label: string;
  /** ICD-10-CM stem; 7th character (A initial, D subsequent) is appended. */
  icd: (side: Side) => { stem: string; description: string };
  xray: { cpt: string; description: string };
  mri?: { cpt: string; description: string };
  preExisting?: (side: Side) => { code: string; description: string };
}

export const REGIONS: Record<Region, RegionInfo> = {
  neck: {
    label: "neck",
    icd: () => ({ stem: "S13.4XX", description: "Sprain of ligaments of cervical spine" }),
    xray: { cpt: "72040", description: "X-ray cervical spine, 2-3 views" },
    mri: { cpt: "72141", description: "MRI cervical spine without contrast" },
    preExisting: () => ({ code: "M47.812", description: "Cervical spondylosis without myelopathy" }),
  },
  low_back: {
    label: "low back",
    icd: () => ({ stem: "S39.012", description: "Strain of muscle, fascia and tendon of lower back" }),
    xray: { cpt: "72100", description: "X-ray lumbosacral spine, 2-3 views" },
    mri: { cpt: "72148", description: "MRI lumbar spine without contrast" },
    preExisting: () => ({ code: "M47.816", description: "Lumbar spondylosis without myelopathy" }),
  },
  knee: {
    label: "knee",
    icd: (s) => ({ stem: s === "right" ? "S83.91X" : "S83.92X", description: `Sprain of unspecified site of ${s} knee` }),
    xray: { cpt: "73562", description: "X-ray knee, 3 views" },
    mri: { cpt: "73721", description: "MRI lower extremity joint without contrast" },
    preExisting: (s) => ({
      code: s === "right" ? "M17.11" : "M17.12",
      description: `Unilateral primary osteoarthritis, ${s} knee`,
    }),
  },
  shoulder: {
    label: "shoulder",
    icd: (s) => ({ stem: s === "right" ? "S43.401" : "S43.402", description: `Unspecified sprain of ${s} shoulder joint` }),
    xray: { cpt: "73030", description: "X-ray shoulder, minimum 2 views" },
    mri: { cpt: "73221", description: "MRI upper extremity joint without contrast" },
    preExisting: (s) => ({
      code: s === "right" ? "M19.011" : "M19.012",
      description: `Primary osteoarthritis, ${s} shoulder`,
    }),
  },
  wrist: {
    label: "wrist",
    icd: (s) => ({ stem: s === "right" ? "S63.501" : "S63.502", description: `Unspecified sprain of ${s} wrist` }),
    xray: { cpt: "73110", description: "X-ray wrist, minimum 3 views" },
  },
  ankle: {
    label: "ankle",
    icd: (s) => ({ stem: s === "right" ? "S93.401" : "S93.402", description: `Sprain of unspecified ligament of ${s} ankle` }),
    xray: { cpt: "73610", description: "X-ray ankle, minimum 3 views" },
  },
  head: {
    label: "head",
    icd: () => ({ stem: "S06.0X0", description: "Concussion without loss of consciousness" }),
    xray: { cpt: "70450", description: "CT head or brain without contrast" },
  },
};

export const PROCEDURES: Record<string, { description: string; feeCents: number }> = {
  "99283": { description: "Emergency dept visit, moderate severity", feeCents: 85000 },
  "99284": { description: "Emergency dept visit, high severity", feeCents: 145000 },
  "72040": { description: REGIONS.neck.xray.description, feeCents: 21000 },
  "72100": { description: REGIONS.low_back.xray.description, feeCents: 23000 },
  "73562": { description: REGIONS.knee.xray.description, feeCents: 19000 },
  "73030": { description: REGIONS.shoulder.xray.description, feeCents: 18000 },
  "73110": { description: REGIONS.wrist.xray.description, feeCents: 17500 },
  "73610": { description: REGIONS.ankle.xray.description, feeCents: 17000 },
  "70450": { description: REGIONS.head.xray.description, feeCents: 125000 },
  "72141": { description: "MRI cervical spine without contrast", feeCents: 210000 },
  "72148": { description: "MRI lumbar spine without contrast", feeCents: 215000 },
  "73721": { description: "MRI lower extremity joint without contrast", feeCents: 195000 },
  "73221": { description: "MRI upper extremity joint without contrast", feeCents: 190000 },
  "99203": { description: "Office visit, new patient, low complexity", feeCents: 31000 },
  "99204": { description: "Office visit, new patient, moderate complexity", feeCents: 42500 },
  "99213": { description: "Office visit, established, low complexity", feeCents: 16500 },
  "99214": { description: "Office visit, established, moderate complexity", feeCents: 24000 },
  "20552": { description: "Trigger point injection, 1-2 muscles", feeCents: 31000 },
  "64483": { description: "Transforaminal epidural injection, lumbar", feeCents: 185000 },
  "97161": { description: "PT evaluation, low complexity", feeCents: 19500 },
  "97162": { description: "PT evaluation, moderate complexity", feeCents: 22500 },
  "97110": { description: "Therapeutic exercise, each 15 min", feeCents: 6500 },
  "97140": { description: "Manual therapy, each 15 min", feeCents: 6000 },
  "97014": { description: "Electrical stimulation, unattended", feeCents: 3500 },
};

export const DRUGS = [
  { name: "Cyclobenzaprine 10 mg tab", qty: 30, cents: 2450 },
  { name: "Ibuprofen 800 mg tab", qty: 60, cents: 1890 },
  { name: "Naproxen 500 mg tab", qty: 60, cents: 2275 },
  { name: "Methocarbamol 750 mg tab", qty: 40, cents: 3120 },
  { name: "Lidocaine 5% patch", qty: 30, cents: 8940 },
  { name: "Acetaminophen 500 mg tab", qty: 100, cents: 1150 },
] as const;

export const MECHANISMS = {
  motor_vehicle: [
    "rear-ended while stopped at a red light",
    "struck on the driver side at an intersection",
    "sideswiped while changing lanes on the highway",
    "hit head-on at low speed in a parking lot",
  ],
  slip_and_fall: [
    "slipped on a wet floor in a grocery store aisle",
    "tripped over uneven pavement on a sidewalk",
    "slipped on ice on an apartment building stairway",
    "fell on a loose stair tread in a parking garage",
  ],
} as const;

export const FIRST = [
  "Marisol", "Dennis", "Priya", "Owen", "Talia", "Gregor", "Nadia", "Curtis", "Imani", "Felix",
  "Rosalind", "Tobias", "Yesenia", "Harlan", "Keiko", "Desmond", "Linnea", "Rafael", "Odette", "Marcus",
  "Saoirse", "Ezra", "Bianca", "Lionel", "Ayla", "Conrad", "Mireille", "Jalen", "Petra", "Wendell",
];
export const LAST = [
  "Okafor", "Lindqvist", "Ramanathan", "Delacroix", "Brennan", "Vasquez", "Thornbury", "Achterberg", "Mbeki", "Castellano",
  "Haverford", "Nakashima", "Pellegrino", "Whitcombe", "Oyelaran", "Szymanski", "Fairweather", "Quintero", "Abernathy", "Kowalczyk",
  "Ferreira", "Ellsworth", "Montague", "Iwasaki", "Galloway", "Dunmore", "Rasmussen", "Bellamy", "Tremblay", "Ashdown",
];
export const PLACES = [
  "Alder Bay", "Briar Glen", "Cobalt Ridge", "Dunmore Flats", "Eastwater", "Fernhollow", "Granite Point", "Halcyon Park",
  "Ironwood", "Juniper Crossing", "Kestrel Hill", "Larkspur Valley", "Millbrook Heights", "Northgate", "Osprey Harbor",
];
