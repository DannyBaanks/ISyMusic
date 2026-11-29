// Runtime de artefactos dentro de ISyMusic.
//
// Dos trabajos, ninguno de los cuales reimplementa lógica de la app original:
//   1. inspeccionar un .ipa con inspect.wasm (el mismo Zig que el CLI)
//   2. ejecutar program.wasm, traducido del binario real de ISyWebKit
// Si algo falta, se dice. Nunca se sustituye un resultado por uno inventado.
const $ = (id) => document.getElementById(id);

let runFn = null;
let inspectInstance = null;

function setText(id, text, cls) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  if (cls !== undefined) el.className = "v " + cls;
}

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- inspección

async function loadInspector() {
  if (inspectInstance) return inspectInstance;
  const res = await fetch("./inspect.wasm", { cache: "no-cache" });
  if (!res.ok) throw new Error(`inspect.wasm ${res.status}`);
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  if (typeof instance.exports.ip2pwa_inspect !== "function") {
    throw new Error("inspect.wasm sin ip2pwa_inspect");
  }
  inspectInstance = instance;
  return instance;
}

async function inspectFile(file) {
  $("fname").textContent = file.name;
  setText("istatus", `analizando ${(file.size / 1024).toFixed(0)} KB…`, "warn");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { exports: e } = await loadInspector();

  // Reservar ambos buffers antes de tomar vistas: memory.grow las invalida.
  const srcPtr = e.ip2pwa_alloc(bytes.length);
  const outCap = 128 * 1024;
  const outPtr = e.ip2pwa_alloc(outCap);
  if (!srcPtr || !outPtr) throw new Error("sin memoria en el módulo");

  new Uint8Array(e.memory.buffer).set(bytes, srcPtr);
  const n = e.ip2pwa_inspect(srcPtr, bytes.length, outPtr, outCap);
  if (!n) throw new Error("el inspector no pudo con el artefacto");

  const json = new TextDecoder().decode(new Uint8Array(e.memory.buffer).slice(outPtr, outPtr + n));
  return JSON.parse(json);
}

function renderReport(r) {
  $("report").hidden = false;
  const cls = r.verdict === "CANDIDATE" ? "ok"
            : r.verdict === "ENCRYPTED_UNSUPPORTED" ? "bad"
            : "warn";
  setText("verdict", r.verdict, "v verdict " + cls);
  setText("why", r.verdict_human);
  setText("app", `${r.app_root}${r.exe.split("/").pop()}`);
  setText("plat", `${r.platform} ${r.minos} · ${r.arch} · ${r.filetype}`);
  setText("enc", r.cryptid === 0 ? "no (cryptid 0)" : `sí (cryptid ${r.cryptid})`, r.cryptid === 0 ? "ok" : "bad");
  setText("imp", `${r.imports} importadas · ${r.defined} definidas`);
  setText("sym", `${r.objc_classes} · ${r.swift_symbols}`);
  setText("hsh", r.sha256.slice(0, 32) + "…");
  const deps = (r.dylibs || []).map((d) => d.split("/").pop().replace(/\.dylib$/, "")).slice(0, 6);
  setText("deps", deps.join(", ") || "—");
  setText("istatus", "analizado", "ok");
}

async function onPick(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  try {
    renderReport(await inspectFile(file));
  } catch (e) {
    setText("istatus", "falló: " + e.message, "bad");
    $("report").hidden = true;
  }
}

// ---------------------------------------------------------------- ejecución

async function boot() {
  try {
    const metaRes = await fetch("./agent-manifest.json", { cache: "no-cache" });
    if (metaRes.ok) {
      const meta = await metaRes.json();
      setText("meta", `${meta.artifact.name} ${meta.artifact.version} · ${meta.artifact.symbol}`);
      if (meta.limitations?.bounds_zeroed !== undefined) $("bounds").textContent = meta.limitations.bounds_zeroed;
    }
    const res = await fetch("./program.wasm", { cache: "no-cache" });
    if (!res.ok) throw new Error(`program.wasm ${res.status}`);
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    if (typeof instance.exports.run !== "function") throw new Error("el módulo no exporta run()");
    runFn = instance.exports.run;
    $("go").disabled = false;
  } catch (e) {
    setText("meta", "falló: " + e.message, "bad");
  }
}

function runOnce() {
  if (!runFn) return;
  const a = BigInt($("a").value || "0");
  const b = BigInt($("b").value || "0");
  const c = BigInt($("c").value || "0");
  try {
    const r = runFn(a, b, c);
    $("out").textContent = r.toString();
    $("out").dataset.value = r.toString();
    $("prov").textContent = `wasm · run(${a}, ${b}, ${c})`;
  } catch (e) {
    $("out").textContent = "trap";
    $("out").dataset.value = "";
    $("prov").textContent = e.message;
  }
}

// Enlace profundo: ?artifact=<url relativa>. Sirve para abrir un artefacto
// concreto sin diálogo de ficheros (y para poder verificarlo sin navegador
// interactivo).
async function fromUrl(url) {
  try {
    setText("istatus", `descargando ${url}…`, "warn");
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const buf = await res.arrayBuffer();
    const name = url.split("/").pop() || "artifact";
    renderReport(await inspectFile(new File([buf], name)));
  } catch (e) {
    setText("istatus", "falló: " + e.message, "bad");
  }
}

$("pick").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", onPick);
$("go").addEventListener("click", runOnce);
boot().then(runOnce);

const deep = new URLSearchParams(location.search).get("artifact");
if (deep) fromUrl(deep);
