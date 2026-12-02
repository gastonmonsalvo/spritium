/**
 * menus.js: Modales de ayuda/acerca, selects personalizados y menús desplegables.
 */

import { refreshIcons } from "./status.js";
import { i18n } from "../i18n/I18nService.js";
import { resetWin98EasterEggClicks } from "./theme.js";
import { syncActionAvailability } from "./actionAvailability.js";

/** Abre el modal de atajos de teclado y refresca sus íconos. */
export function openHelpModal() {
  const modal = document.getElementById("helpModal");
  if (modal) {
    modal.classList.add("open");
    refreshIcons(modal);
  }
}

/**
 * Cierra el modal de atajos de teclado.
 */
export function closeHelpModal() {
  document.getElementById("helpModal")?.classList.remove("open");
}

/**
 * Abre el modal de información sobre Spritium.
 */
export function openAboutModal() {
  const modal = document.getElementById("aboutModal");
  if (modal) {
    modal.classList.add("open");
    refreshIcons(modal);
  }
}

/**
 * Cierra el modal de información sobre Spritium.
 */
export function closeAboutModal() {
  document.getElementById("aboutModal")?.classList.remove("open");
  resetWin98EasterEggClicks();
}

/**
 * Reemplaza los elementos select nativos por dropdowns custom estilizados con el tema.
 */
export function setupCustomSelects() {
  const selects = Array.from(document.querySelectorAll("select"));
  if (!selects.length) return;

  const closeAllCustomSelects = (except = null) => {
    document.querySelectorAll(".custom-select.open").forEach((el) => {
      if (el !== except) el.classList.remove("open");
    });
  };

  const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

  selects.forEach((sel) => {
    if (sel.dataset.enhanced === "1") return;
    sel.dataset.enhanced = "1";

    const wrapper = document.createElement("div");
    wrapper.className = "custom-select";
    if (sel.style.flex) wrapper.style.flex = sel.style.flex;
    if (sel.style.width) wrapper.style.width = sel.style.width;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "custom-select-trigger";

    const labelSpan = document.createElement("span");
    labelSpan.className = "custom-select-label";

    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", "chevron-down");
    icon.className = "ui-icon-sm custom-select-chevron";

    trigger.append(labelSpan, icon);

    const menu = document.createElement("div");
    menu.className = "custom-select-menu";

    const syncView = () => {
      const selectedOpt = sel.options[sel.selectedIndex];
      labelSpan.textContent = selectedOpt ? selectedOpt.textContent : "";
      const currentVal = sel.value;
      menu.querySelectorAll(".custom-select-option").forEach((optBtn) => {
        optBtn.classList.toggle("selected", optBtn.dataset.value === currentVal);
      });
    };

    const appendOptionBtn = (opt) => {
      if (opt.dataset?.dividerBefore === "true") {
        const divider = document.createElement("div");
        divider.className = "custom-select-divider";
        menu.appendChild(divider);
      }
      const optBtn = document.createElement("button");
      optBtn.type = "button";
      optBtn.className = "custom-select-option";
      optBtn.dataset.value = opt.value;
      optBtn.textContent = opt.textContent;
      optBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (sel.value !== opt.value) {
          nativeValueDesc.set.call(sel, opt.value);
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        syncView();
        wrapper.classList.remove("open");
      });
      menu.appendChild(optBtn);
    };

    const rebuildOptions = () => {
      menu.innerHTML = "";
      Array.from(sel.children).forEach((child) => {
        if (child.tagName === "OPTGROUP") {
          const groupLabel = document.createElement("div");
          groupLabel.className = "custom-select-group";
          groupLabel.textContent = child.getAttribute("label") || "";
          menu.appendChild(groupLabel);
          Array.from(child.children).forEach((opt) => {
            if (opt.tagName === "OPTION") appendOptionBtn(opt);
          });
        } else if (child.tagName === "OPTION") {
          appendOptionBtn(child);
        }
      });
      syncView();
    };

    if (nativeValueDesc?.get && nativeValueDesc?.set) {
      Object.defineProperty(sel, "value", {
        configurable: true,
        get() {
          return nativeValueDesc.get.call(this);
        },
        set(val) {
          nativeValueDesc.set.call(this, val);
          syncView();
        },
      });
    }

    const observer = new MutationObserver(() => rebuildOptions());
    observer.observe(sel, { childList: true, subtree: true });

    sel.addEventListener("change", syncView);
    i18n.addEventListener("langchange", () => queueMicrotask(rebuildOptions));

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !wrapper.classList.contains("open");
      closeAllCustomSelects(wrapper);
      if (willOpen) {
        syncView();
        wrapper.classList.add("open");
      } else {
        wrapper.classList.remove("open");
      }
    });

    sel.classList.add("native-select-hidden");
    sel.parentNode.insertBefore(wrapper, sel);
    wrapper.append(sel, trigger, menu);
    rebuildOptions();
    refreshIcons(trigger);
  });

  document.addEventListener("click", () => closeAllCustomSelects());
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllCustomSelects();
  });
}

/**
 * Inicializa la barra de menú superior desplegable y su cierre automático.
 */
export function setupTopMenu() {
  const topMenu = document.getElementById("topMenu");
  if (!topMenu) return;

  const items = Array.from(topMenu.querySelectorAll(".menu-item"));
  const closeAll = () => {
    items.forEach((item) => item.classList.remove("open"));
    topMenu.querySelectorAll(".menu-submenu-item.submenu-open").forEach((s) => s.classList.remove("submenu-open"));
  };

  const syncDropdownScrollHints = (dropdown) => {
    if (!dropdown) return;
    const canScroll = dropdown.scrollHeight > dropdown.clientHeight + 4;
    dropdown.classList.toggle("has-scroll-top", canScroll && dropdown.scrollTop > 4);
    dropdown.classList.toggle(
      "has-scroll-bottom",
      canScroll && dropdown.scrollHeight - dropdown.scrollTop - dropdown.clientHeight > 4,
    );
  };

  topMenu.querySelectorAll(".menu-submenu-item").forEach((subItem) => {
    const subMenu = /** @type {HTMLElement | null} */ (subItem.querySelector(":scope > .menu-submenu"));
    const triggerBtn = subItem.querySelector(":scope > .menu-action");
    subMenu?.addEventListener("scroll", () => syncDropdownScrollHints(subMenu), { passive: true });
    const fitSubmenu = () => {
      if (!subMenu) return;
      subMenu.classList.remove("submenu-flip-left");
      subMenu.style.top = "";
      const vw = typeof window !== "undefined" ? window.innerWidth : 0;
      const vh = typeof window !== "undefined" ? window.innerHeight : 0;
      if (vw && vw > 860) {
        const r = subMenu.getBoundingClientRect();
        if (r.right > vw - 8) subMenu.classList.add("submenu-flip-left");
        if (vh && r.bottom > vh - 10) {
          const shiftUp = Math.min(r.top - 8, r.bottom - (vh - 10));
          if (shiftUp > 0) subMenu.style.top = `${Math.round(-4 - shiftUp)}px`;
        }
      }
      syncDropdownScrollHints(subMenu);
    };
    subItem.addEventListener("mouseenter", fitSubmenu);
    subItem.addEventListener("focusin", fitSubmenu);
    triggerBtn?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 860;
      if (isMobile) {
        const willOpen = !subItem.classList.contains("submenu-open");
        const parentContainer = subItem.parentElement;
        if (willOpen && parentContainer) {
          parentContainer.querySelectorAll(":scope > .menu-submenu-item.submenu-open").forEach((sibling) => {
            if (sibling !== subItem) sibling.classList.remove("submenu-open");
          });
        }
        subItem.classList.toggle("submenu-open", willOpen);
        const parentDropdown = /** @type {HTMLElement | null} */ (subItem.closest(".menu-dropdown"));
        syncDropdownScrollHints(parentDropdown || subMenu);
      } else {
        topMenu.querySelectorAll(".menu-submenu-item.submenu-open").forEach((s) => {
          if (s !== subItem && !s.contains(subItem)) s.classList.remove("submenu-open");
        });
        subItem.classList.add("submenu-open");
        fitSubmenu();
      }
    });
  });

  items.forEach((item) => {
    const dropdown = /** @type {HTMLElement | null} */ (item.querySelector(".menu-dropdown"));
    dropdown?.addEventListener("scroll", () => syncDropdownScrollHints(dropdown), { passive: true });
  });

  const fitDropdownInViewport = (item) => {
    const dropdown = /** @type {HTMLElement | null} */ (item.querySelector(".menu-dropdown"));
    if (!dropdown) return;
    dropdown.style.top = "";
    dropdown.style.left = "";
    dropdown.style.right = "";
    dropdown.style.maxHeight = "";
    dropdown.style.transform = "";
    dropdown.scrollTop = 0;

    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    if (vw && vw <= 860) {
      const margin = 8;
      const triggerRect = item.querySelector(".menu-trigger")?.getBoundingClientRect();
      const top = triggerRect ? Math.round(triggerRect.bottom + 4) : 44;
      dropdown.style.top = `${top}px`;
      if (vh) {
        dropdown.style.maxHeight = `${Math.max(180, Math.floor(vh - top - 62))}px`;
      }
      const ddRect = dropdown.getBoundingClientRect();
      const idealLeft = triggerRect ? triggerRect.left : margin;
      const clampedLeft = Math.max(margin, Math.min(vw - ddRect.width - margin, idealLeft));
      dropdown.style.left = `${Math.round(clampedLeft)}px`;
      dropdown.style.right = "auto";
    } else if (vw) {
      const margin = 8;
      let rect = dropdown.getBoundingClientRect();
      if (rect.right > vw - margin) {
        dropdown.style.left = "auto";
        dropdown.style.right = "0";
        rect = dropdown.getBoundingClientRect();
      }
      if (rect.left < margin) {
        dropdown.style.transform = `translateX(${Math.round(margin - rect.left)}px)`;
      }
    }
    syncDropdownScrollHints(dropdown);
  };

  items.forEach((item) => {
    const trigger = item.querySelector(".menu-trigger");
    if (!trigger) return;

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasOpen = item.classList.contains("open");
      closeAll();
      if (!wasOpen) {
        syncActionAvailability();
        item.classList.add("open");
        fitDropdownInViewport(item);
      }
    });

    item.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse" || (typeof window !== "undefined" && window.innerWidth <= 860)) return;
      if (items.some((other) => other !== item && other.classList.contains("open"))) {
        closeAll();
        item.classList.add("open");
        fitDropdownInViewport(item);
      }
    });
  });

  window.addEventListener("resize", () => {
    const openItem = items.find((item) => item.classList.contains("open"));
    if (openItem) fitDropdownInViewport(openItem);
  });

  topMenu.querySelectorAll('.menu-action:not([aria-haspopup="true"])').forEach((btn) => {
    btn.addEventListener("click", () => closeAll());
  });

  document.addEventListener("click", (e) => {
    if (!topMenu.contains(e.target)) closeAll();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAll();
  });

  const bindDropdown = (menuId, btnId) => {
    const menuEl = document.getElementById(menuId);
    const btnEl = document.getElementById(btnId);
    if (!menuEl || !btnEl) return;
    btnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!menuEl.classList.contains("open")) syncActionAvailability();
      menuEl.classList.toggle("open");
    });
    menuEl.querySelectorAll(".menu-action").forEach((b) => {
      b.addEventListener("click", () => menuEl.classList.remove("open"));
    });
    document.addEventListener("click", (e) => {
      if (!menuEl.contains(e.target)) menuEl.classList.remove("open");
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") menuEl.classList.remove("open");
    });
  };

  bindDropdown("reduceMenuItem", "btnReduceDropdown");
  bindDropdown("paletteExportMenuItem", "btnPaletteExportDropdown");
  bindDropdown("exportFramesMenuItem", "btnExportFramesDropdown");
  bindDropdown("topSaveMenuItem", "btnTopSaveDropdown");

  const mediaMenuEl = document.getElementById("topMediaMenuItem");
  if (mediaMenuEl) {
    document.addEventListener("click", (e) => {
      if (!mediaMenuEl.contains(e.target)) mediaMenuEl.classList.remove("open");
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") mediaMenuEl.classList.remove("open");
    });
  }

  const onionMenuEl = document.getElementById("onionSkinMenuItem");
  const onionBtnEl = document.getElementById("btnOnionConfigDropdown");
  const onionDropEl = document.getElementById("onionSkinDropdown");
  if (onionMenuEl && onionBtnEl && onionDropEl) {
    const setOnionOpen = (open) => {
      onionMenuEl.classList.toggle("open", open);
      onionDropEl.style.display = open ? "block" : "none";
    };
    onionBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      setOnionOpen(!onionMenuEl.classList.contains("open"));
    });
    document.addEventListener("click", (e) => {
      if (!onionMenuEl.contains(e.target)) setOnionOpen(false);
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setOnionOpen(false);
    });
  }
}

