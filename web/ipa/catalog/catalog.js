// Execution Catalog de ISyWebKit.
//
// No traduce ni clasifica nada: eso lo hizo ip2pwa. Esta página sólo verifica
// integridad, presenta el catálogo y ejecuta lo que tenga contrato invocable,
// en un Web Worker y con terminación por timeout.
const $ = (id) => document.getElementById(id);

const STATE = {
  catalog: null,
  entries: [],
  filtered: [],
  rendered: 0,
  filter: "all",
  selected: null,
  receipts: [],
  worker: null,
  stop: null,
  running: false,
};

const PAGE = 60;
const TIMEOUT_MS = 3000;

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fail(msg) {
  $("identity").innerHTML = `<span class="bad">${msg}</span>`;
}

async function boot() {
  let manifest = null;
  try {
    const mr = await fetch("./manifest.json", { cache: "no-cache" });
    if (mr.ok) manifest = await mr.json();
  } catch {}
  try {
    const res = await fetch("./catalog.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`catalog.json ${res.status}`);
    const bytes = await res.arrayBuffer();
    const digest = await sha256Hex(bytes);

    // Integridad catálogo <-> manifiesto: si no cuadra, no se ejecuta nada.
    if (manifest?.catalog && manifest.catalog.sha256 !== digest) {
      fail(`catálogo no coincide con el manifiesto (${digest.slice(0, 12)} != ${manifest.catalog.sha256.slice(0, 12)})`);
      return;
    }
    const cat = JSON.parse(new TextDecoder().decode(bytes));
    STATE.catalog = cat;
    STATE.catalogSha = digest;
    renderSummary(cat, digest, manifest);
    STATE.entries = cat.entries;
    applyFilter();
  } catch (e) {
    fail("no se pudo cargar el catálogo: " + e.message);
  }
}

function renderSummary(cat, digest, manifest) {
  const c = cat.counts;
  const items = [
    ["descubiertas", c.discovered],
    ["traducidas", c.translated],
    ["enlazables", c.linkable],
    ["ejecutables", c.runnable],
    ["invocables", c.invocable],
    ["verificadas", c.verified],
  ];
  $("stats").innerHTML = items
    .map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`)
    .join("");
  $("identity").innerHTML =
    `artefacto <code>${cat.artifact.sha256.slice(0, 16)}…</code> · catálogo <code>${digest.slice(0, 16)}…</code>` +
    (manifest?.catalog ? ` · integridad verificada` : " · sin manifiesto") +
    `<br>schema v${cat.schema_version} · abi v${cat.abi_version} · ${cat.entries.length} entradas`;
}

function matches(e, q) {
  if (!q) return true;
  const hay = [
    e.symbol, e.module, e.name, e.blocker || "",
    ...(e.foreign_types || []).map((f) => `${f.module}.${f.type}`),
    ...(e.external_symbols || []),
  ].join(" ").toLowerCase();
  return hay.includes(q);
}

function applyFilter() {
  const q = $("q").value.trim().toLowerCase();
  const f = STATE.filter;
  STATE.filtered = STATE.entries.filter((e) => {
    if (!matches(e, q)) return false;
    if (f === "invocable") return e.states.invocable;
    if (f === "linkable") return e.states.linkable;
    if (f === "blocked") return !e.states.linkable;
    return true;
  });
  STATE.rendered = 0;
  $("list").innerHTML = "";
  $("count").textContent = `${STATE.filtered.length} de ${STATE.entries.length} clausuras`;
  renderMore();
}

function renderMore() {
  const slice = STATE.filtered.slice(STATE.rendered, STATE.rendered + PAGE);
  const frag = document.createDocumentFragment();
  for (const e of slice) {
    const li = document.createElement("li");
    const state = e.states.invocable ? '<span class="ok">INVOCABLE</span>'
      : e.states.linkable ? '<span class="warn">ENLAZABLE</span>'
      : '<span class="bad">BLOQUEADA</span>';
    li.innerHTML = `<span class="sym">${e.symbol.length > 70 ? e.symbol.slice(0, 68) + "…" : e.symbol}</span>
      <span class="dim">${e.instructions}i · ${e.module || "C"}</span> ${state}`;
    li.addEventListener("click", () => select(e));
    frag.appendChild(li);
  }
  $("list").appendChild(frag);
  STATE.rendered += slice.length;
  $("more").hidden = STATE.rendered >= STATE.filtered.length;
}

function select(e) {
  STATE.selected = e;
  $("inspector").hidden = false;
  const ft = (e.foreign_types || []).map((f) => `${f.module}.${f.type}`);
  const abi = e.abi.status === "supported"
    ? `supported (${(e.abi.params || []).join(", ")}) → ${e.abi.return}`
    : `undetermined${e.abi.reason ? ` — ${e.abi.reason}` : ""}`;
  const rows = [
    ["símbolo", e.symbol], ["módulo", e.module || "—"], ["id", e.id],
    ["funciones", e.functions], ["instrucciones", e.instructions],
    ["shims", (e.shims || []).join(", ") || "—"],
    ["tipos extranjeros", ft.join(", ") || "—"],
    ["símbolos externos", (e.external_symbols || []).join(", ") || "—"],
    ["linkable", e.states.linkable], ["runnable", e.states.runnable],
    ["invocable", e.states.invocable], ["verified", e.states.verified],
    ["ABI", abi], ["bloqueo", e.blocker || "—"],
  ];
  let html = rows.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${String(v)}</span></div>`).join("");
  if (e.abi.evidence) html += `<pre>evidencia ABI: ${e.abi.evidence}</pre>`;

  if (e.states.invocable) {
    const params = e.abi.params || [];
    html += `<div class="row" style="margin-top:.7rem">` +
      params.map((p, i) => `<label class="dim">${p}<br><input type="text" id="arg${i}" value="${i === 0 ? "7" : i === 1 ? "11" : "13"}"></label>`).join("") +
      `<button id="run">ejecutar</button> <button class="ghost" id="cancel" disabled>cancelar</button></div>`;
    html += `<div id="run-out" class="dim" style="margin-top:.5rem"></div>`;
  } else {
    html += `<p class="warn" style="margin:.7rem 0 0">No invocable: ${e.blocker || e.abi.reason || "sin contrato ABI"}.</p>`;
  }
  $("insp-body").innerHTML = html;
  if (e.states.invocable) {
    $("run").addEventListener("click", () => runSelected(e));
    $("cancel").addEventListener("click", cancelRun);
  }
  $("inspector").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function parseArgs(e) {
  const params = e.abi.params || [];
  const out = [];
  const min = -(2n ** 63n), max = 2n ** 63n - 1n;
  for (let i = 0; i < params.length; i++) {
    const raw = ($(`arg${i}`)?.value ?? "").trim();
    if (!/^-?\d+$/.test(raw)) throw new Error(`argumento ${i}: se esperaba un entero, llegó "${raw}"`);
    const v = BigInt(raw);
    if (v < min || v > max) throw new Error(`argumento ${i}: fuera de rango i64`);
    out.push(v.toString());
  }
  return out;
}

function addReceipt(partial) {
  const r = {
    execution_id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    artifact_sha256: STATE.catalog.artifact.sha256,
    catalog_sha256: STATE.catalogSha,
    abi_version: STATE.catalog.abi_version,
    ...partial,
  };
  STATE.receipts.push(r);
  renderReceipts();
  return r;
}

function renderReceipts() {
  $("receipt-count").textContent = `${STATE.receipts.length} ejecuciones`;
  $("receipts").textContent = STATE.receipts.slice(-8).map((r) =>
    `${r.status.padEnd(9)} ${r.closure_symbol} -> ${r.result ?? "-"} (${r.duration_ms}ms)${r.error ? " · " + r.error : ""}`
  ).join("\n") || "sin ejecuciones todavía";
}

function runSelected(e) {
  if (STATE.running) return;
  let args;
  try {
    args = parseArgs(e);
  } catch (err) {
    $("run-out").innerHTML = `<span class="bad">REJECTED</span> · ${err.message}`;
    addReceipt({ closure_id: e.id, closure_symbol: e.symbol, args: null, status: "REJECTED", error: err.message, duration_ms: 0 });
    return;
  }

  const started = performance.now();
  STATE.running = true;
  $("run").disabled = true;
  $("cancel").disabled = false;
  $("run-out").textContent = `ejecutando ${e.symbol}…`;

  const worker = new Worker("./worker.js");
  STATE.worker = worker;
  let settled = false;

  const finish = (status, payload) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    worker.terminate();
    STATE.worker = null;
    STATE.stop = null;
    STATE.running = false;
    $("run").disabled = false;
    $("cancel").disabled = true;
    const ms = Math.round(performance.now() - started);
    if (status === "COMPLETED") {
      $("run-out").innerHTML = `<span class="ok">COMPLETED</span> · <b>${payload.result}</b> · ${ms} ms · wasm ${String(payload.wasmSha || "").slice(0, 12)}…`;
    } else {
      $("run-out").innerHTML = `<span class="bad">${status}</span> · ${payload?.error || ""}`;
    }
    addReceipt({
      closure_id: e.id, closure_symbol: e.symbol, wasm: e.wasm,
      wasm_sha256: payload?.wasmSha || e.wasm_sha256, args,
      result: payload?.result ?? null, status, error: payload?.error || null,
      duration_ms: ms, shims_used: e.shims || [],
      runtime: "web worker", verified: e.states.verified,
    });
  };

  const timer = setTimeout(() => finish("TIMED_OUT", { error: "límite de 3 s" }), TIMEOUT_MS + 100);
  STATE.stop = () => finish("CANCELLED", { error: "cancelado por el usuario" });
  worker.onmessage = (ev) => finish(ev.data.status, ev.data);
  worker.onerror = (ev) => finish("TRAPPED", { error: ev.message || "error del worker" });
  worker.postMessage({ wasmUrl: `./${e.wasm}`, wasmSha: e.wasm_sha256, args });
}

function cancelRun() {
  if (STATE.stop) STATE.stop();
}

$("q").addEventListener("input", applyFilter);
$("more").addEventListener("click", renderMore);
document.querySelectorAll(".chip").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    STATE.filter = b.dataset.filter;
    applyFilter();
  }));
$("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(STATE.receipts, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "isywebkit-execution-receipts.json";
  a.click();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
}

boot();
