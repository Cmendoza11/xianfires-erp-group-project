(() => {
  const root = document.documentElement;
  let theme = "light";

  try {
    const savedTheme = window.localStorage.getItem("djyum-theme");
    if (savedTheme === "light" || savedTheme === "dark") theme = savedTheme;
  } catch (error) {
    console.warn("Theme preference could not be read.", error);
  }

  const updateButtons = () => {
    const nextTheme = root.dataset.theme === "light" ? "dark" : "light";
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
      button.setAttribute("title", `Switch to ${nextTheme} mode`);
      const icon = button.querySelector("[data-theme-icon]");
      if (icon) icon.textContent = nextTheme === "light" ? "☀" : "☾";
    });
  };

  const setTheme = (nextTheme, persist = false) => {
    root.dataset.theme = nextTheme;
    updateButtons();
    if (!persist) return;

    try {
      window.localStorage.setItem("djyum-theme", nextTheme);
    } catch (error) {
      console.warn("Theme preference could not be saved.", error);
    }
  };

  root.dataset.theme = theme;
  document.addEventListener("DOMContentLoaded", updateButtons, { once: true });
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest("[data-theme-toggle]")) return;
    setTheme(root.dataset.theme === "light" ? "dark" : "light", true);
  });
})();
