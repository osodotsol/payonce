// Shows what the server says, twice a second. All text goes in as text, never as HTML.

const $ = (id) => document.getElementById(id);
/** A state as a word, and what it means. */
const STATES = {
  NOT_STARTED: ["Waiting", "Nothing sent"],
  CHECKING: ["Checking", "This id was used before"],
  INTENT_SAVED: ["Saved", "Not sent yet"],
  SIGNED: ["Signed", "About to be sent"],
  SENT: ["Sent", "Asking the ledger"],
  PROVEN_DEAD: ["Expired", "It can never arrive. Making a new one"],
  CONFIRMED: ["Paid once", ""],
  NEEDS_ATTENTION: ["Needs you", ""],
  REFUSED: ["Refused", ""],
};
const TONE = { CONFIRMED: "good", NEEDS_ATTENTION: "bad", REFUSED: "bad", SENT: "busy", SIGNED: "busy", PROVEN_DEAD: "busy", INTENT_SAVED: "", CHECKING: "busy" };

function element(name, text, className) {
  const e = document.createElement(name);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

function list(target, title, lines, className) {
  target.replaceChildren();
  if (!lines?.length) return;
  const box = element("div", undefined, `notice ${className}`);
  const items = element("ul");
  for (const line of lines.slice(0, 12)) items.append(element("li", line));
  if (lines.length > 12) items.append(element("li", `and ${lines.length - 12} more`));
  box.append(element("strong", title), items);
  target.append(box);
}

function cell(label, ...content) {
  const td = element("td");
  td.dataset.label = label;
  const box = element("div");
  box.append(...content);
  td.append(box);
  return td;
}

/** A transaction, linked to stellar.expert unless the ledger is a pretend one. */
function transaction(hash, dryRun) {
  if (dryRun) return element("span", `${hash.slice(0, 8)}…`, "mono quiet");
  const a = element("a", `${hash.slice(0, 8)}…`, "mono");
  a.href = `https://stellar.expert/explorer/testnet/tx/${hash}`;
  a.title = hash;
  a.setAttribute("aria-label", `Transaction ${hash} on stellar.expert`);
  return a;
}

function row(r, dryRun) {
  const tr = element("tr");
  const [word, meaning] = STATES[r.state] ?? [r.state, ""];
  const hash = r.evidence?.txHash;
  const about = r.reason ?? meaning;
  tr.append(
    cell("Person", element("strong", r.name || r.id), element("span", `${r.address.slice(0, 6)}…${r.address.slice(-6)}`, "quiet mono")),
    cell("Amount", element("span", `${r.amount} ${r.asset === "native" ? "XLM" : r.asset.split(":")[0]}`)),
    cell("State", element("span", word, `state ${TONE[r.state] ?? ""}`), ...(about ? [element("span", about, "quiet")] : []), element("span", `retries blocked: ${r.retriesBlocked}`, r.retriesBlocked ? "blocked" : "quiet")),
    cell("Transaction", hash ? transaction(hash, dryRun) : element("span", r.evidence?.receipt ? "settled by its receipt" : "none yet", "quiet")),
  );
  return tr;
}

function event(e, dryRun) {
  const li = element("li", undefined, e.tone);
  const time = element("time", new Date(e.at).toLocaleTimeString([], { hour12: false }));
  time.dateTime = e.at;
  const line = element("p");
  line.append(element("strong", e.who), ` ${e.text}`, ...(e.times > 1 ? [element("span", ` ×${e.times}`, "quiet")] : []), ...(e.hash ? [" ", transaction(e.hash, dryRun)] : []));
  li.append(time, line);
  return li;
}

/** Where the figure "paid twice" comes from. */
function source({ counted, total }, data) {
  const ledger = data.dryRun ? "the pretend ledger" : "Stellar's public ledger";
  if (!total) return "Load a list to begin.";
  if (counted?.state === "done") return `Paid twice was counted on ${ledger} at ${new Date(counted.at).toLocaleTimeString([], { hour12: false })}.`;
  if (counted?.state === "reading") return `Counting on ${ledger}…`;
  if (counted?.state === "failed") return `From this app's own records. ${ledger[0].toUpperCase()}${ledger.slice(1)} did not answer.`;
  return `From this app's own records. Counted on ${ledger} when the list is done.`;
}

let shown = "";
let listed = "";
function show(data) {
  const now = JSON.stringify(data);
  if (now === shown) return;
  shown = now;
  const { rows, summary: s, activity } = data;
  $("network").textContent = data.dryRun ? "Dry run, pretend ledger" : "Stellar testnet";
  $("network").classList.toggle("dry", data.dryRun);
  const from = element("span", `${data.payer.slice(0, 6)}…${data.payer.slice(-6)}`, "mono");
  from.title = data.payer;
  $("about").replaceChildren(`Pay a list of people, each one once. ${data.dryRun ? "Nothing here is a real payment. " : ""}Paying from `, from, `, in ${data.mode} mode.`);

  $("once").textContent = s.paidOnce;
  $("twice").textContent = s.paidTwice;
  $("twice").className = s.paidTwice ? "wrong" : "";
  $("missing").textContent = s.missing;
  $("moved").textContent = `${s.moved} of ${s.listTotal}`;
  $("progress").max = s.total || 1;
  $("progress").value = s.total - s.missing;
  $("counted").textContent = source(s, data);
  $("banner").hidden = !data.banner;
  $("banner").textContent = data.banner ?? "";

  // Only what changed is drawn again, so that a link keeps its focus while others are being paid.
  const table = JSON.stringify(rows);
  if (table !== listed) {
    listed = table;
    const fresh = rows.map((r) => row(r, data.dryRun));
    const old = [...$("rows").children];
    if (old.length === fresh.length) fresh.forEach((tr, i) => old[i].isEqualNode(tr) || old[i].replaceWith(tr));
    else $("rows").replaceChildren(...fresh);
  }
  document.querySelector("table").hidden = !rows.length;
  $("feed").replaceChildren(...activity.map((e) => event(e, data.dryRun)));
  $("quiet").hidden = activity.length > 0;

  const count = (state) => rows.filter((r) => r.state === state).length;
  const attention = count("NEEDS_ATTENTION") + count("REFUSED");
  const open = data.started && !data.finished;
  $("summary").textContent = !rows.length
    ? "No list loaded yet."
    : !data.started
      ? `${rows.length} payments on the list. Nothing has been sent for it yet.`
      : `${count("CONFIRMED")} of ${rows.length} paid${attention ? `, ${attention} need you` : ""}.${data.trouble ? ` Stopped: ${data.trouble}` : data.running ? " Working…" : ""}`;
  if (rows.length) $("help").open = $("help").open && !show.listSeen;
  show.listSeen = rows.length > 0;
  $("pay").disabled = !rows.length || data.running;
  $("pay").textContent = open && !data.running ? "Go on" : "Pay all";
  $("file").disabled = open;
  $("proof").hidden = !data.started;
}

async function refresh() {
  try {
    show(await (await fetch("/api/batch", { signal: AbortSignal.timeout(4000) })).json());
    $("offline").hidden = true;
  } catch {
    $("offline").hidden = false;
    shown = "";
  }
}

async function post(path, body) {
  try {
    const res = await fetch(path, { method: "POST", headers: { "x-payout-console": "1" }, body });
    return await res.json();
  } catch {
    return { problems: ["the server did not answer"] };
  }
}

$("file").addEventListener("change", async () => {
  const [file] = $("file").files;
  if (!file) return;
  const { problems, notes } = await post("/api/batch", await file.text());
  $("file").value = "";
  list($("problems"), "This file was not loaded. Nothing has changed.", problems, "bad");
  list($("notes"), "Please check", notes, "warn");
  await refresh();
});
$("pay").addEventListener("click", async () => {
  $("pay").disabled = true;
  list($("problems"), "Could not start", (await post("/api/pay")).problems, "bad");
  shown = "";
  await refresh();
});

for (;;) {
  await refresh();
  await new Promise((r) => setTimeout(r, 500));
}
