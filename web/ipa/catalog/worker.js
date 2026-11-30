// Ejecutor aislado del catálogo.
//
// Recibe {wasmUrl, wasmSha, args}. Verifica el sha del módulo, lo instancia SIN
// imports (ningún módulo puede pedir capacidades del host) y llama a `run`.
// El timeout y la cancelación los aplica el hilo principal terminando el worker.
self.onmessage = async (ev) => {
  const { wasmUrl, wasmSha, args } = ev.data || {};
  try {
    if (typeof wasmUrl !== "string" || !wasmUrl.startsWith("./wasm/")) {
      postMessage({ status: "REJECTED", error: "ruta de módulo no permitida" });
      return;
    }
    const res = await fetch(wasmUrl, { cache: "no-cache" });
    if (!res.ok) throw new Error(`módulo ${res.status}`);
    const bytes = await res.arrayBuffer();

    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (wasmSha && hex !== wasmSha) {
      postMessage({ status: "REJECTED", error: "sha256 del wasm no coincide con el catálogo", wasmSha: hex });
      return;
    }

    let instance;
    try {
      ({ instance } = await WebAssembly.instantiate(bytes, {}));
    } catch (e) {
      postMessage({ status: "REJECTED", error: "módulo rechazado (imports o validación): " + e.message, wasmSha: hex });
      return;
    }

    const run = instance.exports.run;
    if (typeof run !== "function") {
      postMessage({ status: "REJECTED", error: "el módulo no exporta run()", wasmSha: hex });
      return;
    }

    const a = args.map((x) => BigInt(x));
    while (a.length < 3) a.push(0n);
    try {
      const out = run(a[0], a[1], a[2]);
      postMessage({ status: "COMPLETED", result: out.toString(), wasmSha: hex });
    } catch (e) {
      postMessage({ status: "TRAPPED", error: String(e && e.message ? e.message : e), wasmSha: hex });
    }
  } catch (e) {
    postMessage({ status: "REJECTED", error: String(e && e.message ? e.message : e) });
  }
};
