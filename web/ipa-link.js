// Acceso al runtime de artefactos desde Ajustes.
//
// Vive fuera de app.js a propósito: ISyMusic lo están tocando otros agentes y
// esto no necesita reestructurar nada. Observa el contenedor de la vista y, sólo
// cuando la pestaña activa es Ajustes, añade una fila al final.
(() => {
  const view = document.getElementById("view");
  const tabs = document.getElementById("tabs");
  if (!view) return;

  const activeTab = () => {
    const b = document.querySelector("#tabs button.on");
    return b ? b.dataset.tab : null;
  };

  function inject() {
    if (activeTab() !== "settings") return;
    if (view.querySelector("[data-ipa-entry]")) return;

    const title = document.createElement("div");
    title.className = "gtitle";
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

  new MutationObserver(inject).observe(view, { childList: true });
  if (tabs) tabs.addEventListener("click", () => setTimeout(inject, 0));
  inject();
})();
