// Runtime de artefactos dentro de ISyMusic.
//
// Dos trabajos, ninguno de los cuales reimplementa lógica de la app original:
//   1. inspeccionar un .ipa con inspect.wasm (el mismo Zig que el CLI)
//   2. ejecutar program.wasm, traducido del binario real de ISyWebKit
// Si algo falta, se dice. Nunca se sustituye un resultado por uno inventado.
const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);

const MAX_ARTIFACT_BYTES = 128 * 1024 * 1024;
const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;

let runFn = null;
let inspectModule = null;

/**
 * Resuelve ?artifact= estrictamente dentro del mismo origen y directorio actual (sin traversal,
 * sin esquemas externos ni protocol-relative).
 */
function resolveArtifactUrl(raw, baseHref = globalThis.location?.href || "http://localhost/ipa/") {
  if (typeof raw !== "string") throw new Error("artefacto inválido");
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) throw new Error("ruta de artefacto inválida");
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\")) {
    throw new Error("solo se permiten rutas relativas del mismo origen");
  }
  let decoded;
  try { decoded = decodeURIComponent(trimmed); } catch { throw new Error("ruta mal codificada"); }
  if (decoded.includes("..") || decoded.includes("\\") || /[\u0000-\u001f]/.test(decoded)) {
    throw new Error("ruta de artefacto no permitida");
  }
  const base = new URL("./", baseHref);
  const resolved = new URL(trimmed, base);
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) {
    throw new Error("el artefacto debe pertenecer al mismo directorio y origen");
  }
  if (!/\.(ipa|zip)$/i.test(resolved.pathname)) {
    throw new Error("extensión de artefacto no permitida");
  }
  return resolved.href;
}

/** Valida entrada entera de 64 bits con signo sin truncamiento silencioso. */
function parseAbiInt64(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return 0n;
  if (s.length > 22 || !/^-?\d+$/.test(s)) throw new Error(`entero inválido: ${s.slice(0, 24)}`);
  const v = BigInt(s);
  if (v < INT64_MIN || v > INT64_MAX) throw new Error("fuera de rango int64");
  return v;
}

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

async function loadInspectorModule() {
  if (inspectModule) return inspectModule;
  const res = await fetch("./inspect.wasm", { cache: "no-cache", credentials: "omit", redirect: "error" });
  if (!res.ok) throw new Error(`inspect.wasm ${res.status}`);
  inspectModule = await WebAssembly.compile(await res.arrayBuffer());
  const exportsList = WebAssembly.Module.exports(inspectModule).map((x) => x.name);
  if (!exportsList.includes("ip2pwa_inspect") || !exportsList.includes("ip2pwa_alloc")) {
    inspectModule = null;
    throw new Error("inspect.wasm sin exports requeridos");
  }
  return inspectModule;
}

/**
 * Instancia desechable por inspección: inspect.wasm no exporta `free()`, así que crear una
 * nueva WebAssembly.Instance desde el WebAssembly.Module cacheado evita fuga lineal de memoria.
 */
async function inspectBytesWithModule(mod, bytes) {
  if (bytes.length > MAX_ARTIFACT_BYTES) throw new Error("artefacto demasiado grande");
  const instance = await WebAssembly.instantiate(mod, {});
  const e = instance.exports;
  const srcPtr = e.ip2pwa_alloc(bytes.length);
  const outCap = 128 * 1024;
  const outPtr = e.ip2pwa_alloc(outCap);
  if (!srcPtr || !outPtr) throw new Error("sin memoria en el módulo");

  new Uint8Array(e.memory.buffer).set(bytes, srcPtr);
  const n = e.ip2pwa_inspect(srcPtr, bytes.length, outPtr, outCap);
  if (!n) throw new Error("el inspector no pudo con el artefacto");

  const json = new TextDecoder().decode(new Uint8Array(e.memory.buffer).slice(outPtr, outPtr + n));
  return { report: JSON.parse(json), memBytes: e.memory.buffer.byteLength };
}

async function inspectFile(file) {
  if (file.size > MAX_ARTIFACT_BYTES) throw new Error("artefacto demasiado grande");
  $("fname").textContent = file.name;
  setText("istatus", `analizando ${(file.size / 1024).toFixed(0)} KB…`, "warn");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mod = await loadInspectorModule();
  const { report } = await inspectBytesWithModule(mod, bytes);
  return report;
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
  try {
    const a = parseAbiInt64($("a").value);
    const b = parseAbiInt64($("b").value);
    const c = parseAbiInt64($("c").value);
    const r = runFn(a, b, c);
    $("out").textContent = r.toString();
    $("out").dataset.value = r.toString();
    $("prov").textContent = `wasm · run(${a}, ${b}, ${c})`;
  } catch (e) {
    $("out").textContent = "error";
    $("out").dataset.value = "";
    $("prov").textContent = e.message;
  }
}

// Enlace profundo: ?artifact=<url relativa>. Sirve para abrir un artefacto
// concreto sin diálogo de ficheros (solo mismo origen y directorio).
async function fromUrl(url) {
  try {
    const safeUrl = resolveArtifactUrl(url);
    setText("istatus", `descargando ${url}…`, "warn");
    const res = await fetch(safeUrl, { cache: "no-cache", credentials: "omit", redirect: "error" });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_ARTIFACT_BYTES) throw new Error("artefacto demasiado grande");
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_ARTIFACT_BYTES) throw new Error("artefacto demasiado grande");
    const name = new URL(safeUrl).pathname.split("/").pop() || "artifact";
    renderReport(await inspectFile(new File([buf], name)));
  } catch (e) {
    setText("istatus", "falló: " + e.message, "bad");
  }
}

globalThis.__ipaRuntimeHelpers = { resolveArtifactUrl, parseAbiInt64, inspectBytesWithModule };

if (typeof document !== "undefined") {
  $("pick")?.addEventListener("click", () => $("file")?.click());
  $("file")?.addEventListener("change", onPick);
  $("go")?.addEventListener("click", runOnce);
  boot().then(runOnce);

  const deep = new URLSearchParams(location.search).get("artifact");
  if (deep) fromUrl(deep);
}
