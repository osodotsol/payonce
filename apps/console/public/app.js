// Shows what the server says, twice a second. All text goes in as text, never as HTML.

const $ = (id) => document.getElementById(id);
const MEANING = {
  NOT_STARTED: "Waiting for you",
  CHECKING: "Known id, being compared",
  INTENT_SAVED: "Saved, not sent yet",
  SIGNED: "Signed and saved",
  SENT: "Sent, waiting for the ledger",
  PROVEN_DEAD: "Did not land, will be rebuilt",
  CONFIRMED: "Paid once",
  NEEDS_ATTENTION: "Stopped, needs you",
  REFUSED: "Refused, nothing sent",
};
const TONE = { CONFIRMED: "good", NEEDS_ATTENTION: "bad", REFUSED: "bad", SENT: "busy", SIGNED: "busy", PROVEN_DEAD: "busy", INTENT_SAVED: "busy", CHECKING: "busy" };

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

function row(r, dryRun) {
  const tr = element("tr");
  const state = element("span", r.state, `state ${TONE[r.state] ?? ""}`);
  const hash = r.evidence?.txHash;
  let transaction = element("span", hash ? `${hash.slice(0, 8)}…` : r.evidence?.receipt ? "settled by its receipt" : "none yet", "quiet");
  if (hash && !dryRun) {
    transaction = element("a", `${hash.slice(0, 8)}…`);
    transaction.href = `https://stellar.expert/explorer/testnet/tx/${hash}`;
    transaction.setAttribute("aria-label", `Transaction ${hash} on stellar.expert`);
  }
  tr.append(
    cell("Payee", element("strong", r.name || r.id), element("span", r.id, "quiet"), element("span", `${r.address.slice(0, 6)}…${r.address.slice(-6)}`, "quiet mono")),
    cell("Amount", element("span", `${r.amount} ${r.asset === "native" ? "XLM" : r.asset.split(":")[0]}`, "mono")),
    cell("State", state, element("span", r.reason ?? MEANING[r.state] ?? "", "quiet")),
    cell("Transaction", transaction),
  );
  return tr;
}

let shown = "";
function show(data) {
  const now = JSON.stringify(data);
  if (now === shown) return;
  shown = now;
  $("about").textContent = `${data.network}, ${data.mode} mode, paying from ${data.payer}`;
  $("dry").hidden = !data.dryRun;
  const count = (state) => data.rows.filter((r) => r.state === state).length;
  $("rows").replaceChildren(...data.rows.map((r) => row(r, data.dryRun)));
  document.querySelector("table").hidden = !data.rows.length;
  const attention = count("NEEDS_ATTENTION") + count("REFUSED");
  const open = data.started && !data.finished;
  $("summary").textContent = !data.rows.length
    ? "No list loaded yet."
    : !data.started
      ? `${data.rows.length} payments on the list. Nothing has been sent.`
      : `${count("CONFIRMED")} of ${data.rows.length} paid${attention ? `, ${attention} need you` : ""}.${data.trouble ? ` Stopped: ${data.trouble}` : data.running ? " Working…" : ""}`;
  $("pay").disabled = !data.rows.length || data.running || data.finished;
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
  await refresh();
});

for (;;) {
  await refresh();
  await new Promise((r) => setTimeout(r, 500));
}
