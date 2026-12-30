// Reads the payout list. A file with any problem is refused as a whole, so a batch never starts half right.

import { Asset, Networks } from "@stellar/stellar-sdk";
import { InvalidPayment, toUnits, validatePayment } from "payonce";

export const COLUMNS = ["id", "name", "address", "amount", "asset"];
const REQUIRED = COLUMNS.slice(0, 4);
export const MAX_ROWS = 1000;

/** CSV text to records: quotes, doubled quotes, line breaks inside quotes, CRLF and a byte order mark. */
export function parseCsv(text) {
  const records = [];
  let line = 1;
  let record = { line, fields: [] };
  let field = "";
  let quoted = false;
  let wasQuoted = false;
  const endField = () => {
    record.fields.push(wasQuoted ? field : field.trim());
    field = "";
    wasQuoted = false;
  };
  const endRecord = () => {
    endField();
    if (record.fields.some((f) => f !== "")) records.push(record);
    record = { line: line + 1, fields: [] };
  };
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') field += source[++i];
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field.trim() === "" && !wasQuoted) {
      field = "";
      quoted = wasQuoted = true;
    } else if (c === ",") endField();
    else if (c === "\n") endRecord();
    else if (!(wasQuoted && c.trim() === "")) field += c;
    if (c === "\n") line++;
  }
  if (quoted) throw new Error(`line ${record.line}: a quote is opened but never closed`);
  if (field !== "" || record.fields.length) endRecord();
  return records;
}

/**
 * The payout list, one row for each payment.
 * @param {{ payer: string, mode: "classic" | "receipt", receiptContract?: string }} context
 * @returns {{ rows: { id: string, name: string, address: string, amount: string, asset: string }[], problems: string[], notes: string[] }}
 */
export function readPayouts(text, { payer, mode, receiptContract }) {
  let records;
  try {
    records = parseCsv(text);
  } catch (e) {
    return { rows: [], problems: [e.message], notes: [] };
  }
  const [head, ...body] = records;
  const names = head?.fields.map((f) => f.toLowerCase()) ?? [];
  const missing = REQUIRED.filter((c) => !names.includes(c));
  const unknown = names.filter((n) => !COLUMNS.includes(n));
  const problems = [];
  if (missing.length) problems.push(`the first line must name the columns; missing: ${missing.join(", ")}`);
  if (unknown.length) problems.push(`unknown column: ${unknown.map((n) => n || "(empty)").join(", ")}`);
  if (new Set(names).size !== names.length) problems.push("a column is named twice");
  if (problems.length) return { rows: [], problems, notes: [] };
  if (!body.length) return { rows: [], problems: ["the file has no payments"], notes: [] };
  if (body.length > MAX_ROWS) return { rows: [], problems: [`the file has ${body.length} payments; the limit is ${MAX_ROWS}`], notes: [] };

  const seen = new Map();
  const addresses = new Map();
  const notes = [];
  const rows = body.map(({ line, fields }) => {
    const row = { id: "", name: "", address: "", amount: "", asset: "", ...Object.fromEntries(names.map((n, i) => [n, fields[i] ?? ""])) };
    row.asset ||= "native";
    if (fields.length !== names.length) problems.push(`line ${line}: ${fields.length} fields, but there are ${names.length} columns`);
    else {
      if (!row.id) problems.push(`line ${line}: id is empty; it is what stops a second payment`);
      else if (seen.has(row.id)) problems.push(`line ${line}: id "${row.id}" is already used on line ${seen.get(row.id)}`);
      else seen.set(row.id, line);
      try {
        // The library's own check, before anything is saved.
        validatePayment({ payer, to: row.address, asset: row.asset, amount: toUnitsOf(row.amount) }, mode);
        // Neither has a way to give money back.
        if (row.address === receiptContract) throw new InvalidPayment("address is the receipt contract; money sent there is lost");
        if (row.address === tokenContract(row.asset)) throw new InvalidPayment("address is the token's own contract; money sent there is lost");
      } catch (e) {
        problems.push(`line ${line}: ${e.message.replace(/^to must/, "address must")}`);
      }
      if (addresses.has(row.address)) notes.push(`line ${line} pays the same address as line ${addresses.get(row.address)}, under another id. Both will be paid.`);
      else addresses.set(row.address, line);
    }
    return row;
  });
  return { rows: problems.length ? [] : rows, problems, notes: problems.length ? [] : notes };
}

function tokenContract(asset) {
  return (asset === "native" ? Asset.native() : new Asset(...asset.split(":"))).contractId(Networks.TESTNET);
}

function toUnitsOf(amount) {
  if (amount === "") throw new InvalidPayment("amount is empty");
  return toUnits(amount);
}
