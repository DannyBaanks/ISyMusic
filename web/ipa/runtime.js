// Runtime de artefactos dentro de ISyMusic.
//
// Este archivo no implementa ninguna lógica de la app original: carga
// program.wasm (traducido del binario real de ISyWebKit) y llama a su export
// `run`. Si el módulo falta o la firma no coincide, lo dice; nunca sustituye
// el resultado por una respuesta en JavaScript.
const $ = (id) => document.getElementById(id);

const statusEl = $("status");
const outEl = $("out");
const provEl = $("prov");
const goEl = $("go");

let runFn = null;
let meta = null;

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = "v " + (cls || "");
}

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function boot() {
  try {
    // Metadatos: se muestran tal cual vienen, sin adornos.
    const metaRes = await fetch("./agent-manifest.json", { cache: "no-cache" });
    if (metaRes.ok) {
      meta = await metaRes.json();
      $("art").textContent = `${meta.artifact.name} ${meta.artifact.version} · ${meta.artifact.arch}/${meta.artifact.platform}`;
      $("sym").textContent = meta.artifact.symbol;
      const b = meta.limitations?.bounds_zeroed;
      if (b !== undefined) $("bounds").textContent = b;
    }

    const res = await fetch("./program.wasm", { cache: "no-cache" });
    if (!res.ok) throw new Error(`program.wasm ${res.status}`);
    const bytes = await res.arrayBuffer();
    $("sha").textContent = (await sha256Hex(bytes)).slice(0, 32) + "…";

    const { instance } = await WebAssembly.instantiate(bytes, {});
    if (typeof instance.exports.run !== "function") throw new Error("el módulo no exporta run()");
    runFn = instance.exports.run;
    goEl.disabled = false;
    setStatus("módulo cargado", "ok");
  } catch (e) {
    setStatus("falló: " + e.message, "bad");
  }
}

function runOnce() {
  if (!runFn) return;
  const a = BigInt($("a").value || "0");
  const b = BigInt($("b").value || "0");
  const c = BigInt($("c").value || "0");
  try {
    const r = runFn(a, b, c);
    outEl.textContent = r.toString();
    provEl.textContent = `wasm · run(${a}, ${b}, ${c})`;
    outEl.dataset.value = r.toString();
  } catch (e) {
    outEl.textContent = "trap";
    provEl.textContent = e.message;
    outEl.dataset.value = "";
  }
}

goEl.addEventListener("click", runOnce);
boot().then(runOnce);
