// Acceso al runtime de artefactos desde Ajustes.
//
// Vive fuera de app.js a propósito: ISyMusic lo están tocando otros agentes y
// esto no necesita reestructurar nada.
//
// Ojo con el orden real de app.js `render()`: primero reemplaza `#view`, y sólo
// al final mueve la clase `.on` de las pestañas. Por eso no basta con observar
// el contenido: hay que observar también las pestañas, o la inyección se pierde
// (y al ir de Ajustes a Inicio podría aterrizar en la vista equivocada).
(() => {
  const view = document.getElementById("view");
  const tabs = document.getElementById("tabs");
  if (!view || !tabs) return;

  const activeTab = () => {
    const b = document.querySelector("#tabs button.on");
    return b ? b.dataset.tab : null;
  };

  function remove() {
    view.querySelectorAll("[data-ipa-entry]").forEach((n) => n.remove());
  }

  function inject() {
    if (activeTab() !== "settings" || !view.querySelector('[data-pref-page="advanced"]')) {
      remove();
      return;
    }
    if (view.querySelector("[data-ipa-entry]")) return;

    const title = document.createElement("div");
    title.className = "gtitle";
    title.dataset.ipaEntry = "1";
    title.textContent = "Avanzado";

    const group = document.createElement("div");
    group.className = "group";
    group.dataset.ipaEntry = "1";

    const link = document.createElement("a");
    link.className = "it";
    link.href = "ipa/";
    link.innerHTML = "<b>Runtime de artefactos</b><span>Ejecutar código de un IPA</span>";

    group.appendChild(link);
    view.append(title, group);
  }

  // Señal 1: el contenido de la vista cambió.
  new MutationObserver(inject).observe(view, { childList: true });
  // Señal 2: la pestaña activa cambió (llega después del contenido).
  new MutationObserver(() => setTimeout(inject, 0)).observe(tabs, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  tabs.addEventListener("click", () => setTimeout(inject, 0));
  inject();
})();
