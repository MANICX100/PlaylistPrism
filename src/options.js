(async () => {
  const { storage } = globalThis.browser ?? chrome;
  const fieldset = document.querySelector("fieldset");
  const status = document.querySelector("p");
  const { site = "ChatGPT" } = await storage.local.get("site");
  fieldset.querySelector(`[value="${site}"]`).checked = true;
  fieldset.disabled = false;
  fieldset.addEventListener("change", async (e) => {
    try {
      await storage.local.set({ site: e.target.value });
      status.textContent = "Saved. Applies to the next summary.";
    } catch {
      status.textContent = "Couldn’t save. Try again.";
    }
  });
})();
