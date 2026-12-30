import { crc32 } from "node:zlib";

/** Custom objects for the Salesforce test org, shaped like a personal-injury case system. Not any company's product. */
export const API_VERSION = "62.0";
export const PERMISSION_SET = "Case_Guide_Test";

type Field = { name: string; label: string; xml: string };
const text = (name: string, label: string, length = 255): Field => ({ name, label, xml: `<length>${length}</length><type>Text</type>` });
const unique = (name: string, label: string): Field => ({
  name, label, xml: "<caseSensitive>true</caseSensitive><externalId>true</externalId><length>255</length><type>Text</type><unique>true</unique>",
});
const date = (name: string, label: string): Field => ({ name, label, xml: "<type>Date</type>" });
const long = (name: string, label: string): Field => ({ name, label, xml: "<length>32768</length><type>LongTextArea</type><visibleLines>8</visibleLines>" });
const lookup = (name: string, label: string, to: string, rel: string): Field => ({
  name, label, xml: `<deleteConstraint>SetNull</deleteConstraint><referenceTo>${to}</referenceTo><relationshipLabel>${rel.replace(/_/g, " ")}</relationshipLabel><relationshipName>${rel}</relationshipName><type>Lookup</type>`,
});

/** Fields every written record carries. */
const written = [
  text("Source_Ref__c", "Source reference"),
  unique("Idempotency_Key__c", "Idempotency key"),
  text("Payload_Hash__c", "Payload hash", 64),
];
const child = (rel: string) => [lookup("Matter__c", "Matter", "Matter__c", rel), ...written];

export const OBJECTS = [
  { name: "Case_Contact__c", label: "Case Contact", nameField: "<label>Contact Name</label><type>Text</type>",
    fields: [unique("Contact_Ref__c", "Contact reference"), date("Date_of_Birth__c", "Date of birth")] },
  { name: "Matter__c", label: "Matter", nameField: "<displayFormat>M-{00000}</displayFormat><label>Matter Name</label><type>AutoNumber</type>",
    fields: [unique("Matter_Number__c", "Matter number"), text("Status__c", "Status", 80), date("Incident_Date__c", "Incident date"),
      lookup("Client__c", "Client", "Case_Contact__c", "Matters")] },
  { name: "Case_Document__c", label: "Case Document", nameField: "<displayFormat>D-{00000}</displayFormat><label>Document Name</label><type>AutoNumber</type>",
    fields: [...child("Case_Documents"), text("Title__c", "Title")] },
  { name: "Case_Note__c", label: "Case Note", nameField: "<displayFormat>N-{00000}</displayFormat><label>Note Name</label><type>AutoNumber</type>",
    fields: [...child("Case_Notes"), long("Body__c", "Body")] },
];

const NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"';
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function metadataFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const o of OBJECTS) {
    files[`objects/${o.name}.object`] = `${HEAD}<CustomObject ${NS}><deploymentStatus>Deployed</deploymentStatus><description>Case Guide Copilot sample data only</description>${
      o.fields.map((f) => `<fields><fullName>${f.name}</fullName><label>${f.label}</label>${f.xml}</fields>`).join("")
    }<label>${o.label}</label><nameField>${o.nameField}</nameField><pluralLabel>${o.label}s</pluralLabel><sharingModel>ReadWrite</sharingModel></CustomObject>\n`;
  }
  files[`permissionsets/${PERMISSION_SET}.permissionset`] = `${HEAD}<PermissionSet ${NS}>${
    OBJECTS.flatMap((o) => o.fields.map((f) => `<fieldPermissions><editable>true</editable><field>${o.name}.${f.name}</field><readable>true</readable></fieldPermissions>`)).join("")
  }<label>Case Guide test access</label>${
    OBJECTS.map((o) => `<objectPermissions><allowCreate>true</allowCreate><allowDelete>true</allowDelete><allowEdit>true</allowEdit><allowRead>true</allowRead><modifyAllRecords>true</modifyAllRecords><object>${o.name}</object><viewAllRecords>true</viewAllRecords></objectPermissions>`).join("")
  }</PermissionSet>\n`;
  files["package.xml"] = `${HEAD}<Package ${NS}><types>${OBJECTS.map((o) => `<members>${o.name}</members>`).join("")}<name>CustomObject</name></types><types><members>${PERMISSION_SET}</members><name>PermissionSet</name></types><version>${API_VERSION}</version></Package>\n`;
  return files;
}

/** A plain uncompressed zip, enough for a small metadata package. */
export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = Buffer.from(name);
    const d = Buffer.from(content);
    const meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0);
    meta.writeUInt16LE(0x21, 8); // 1980-01-01
    meta.writeUInt32LE(crc32(d), 10);
    meta.writeUInt32LE(d.length, 14);
    meta.writeUInt32LE(d.length, 18);
    meta.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), meta, n, d]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), meta, tail, n]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(index.length, 4);
  end.writeUInt16LE(index.length, 6);
  end.writeUInt32LE(dir.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from("PK\x05\x06", "latin1"), end]);
}
