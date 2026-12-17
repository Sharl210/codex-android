(() => {
  "use strict";

  const text = {
    en: { heading: "Terminal", close: "Close terminal", keys: "Terminal keys", busy: "Input is busy. Try again.",
      left: "Left arrow", down: "Down arrow", up: "Up arrow", right: "Right arrow" },
    zh: { heading: "终端", close: "关闭终端", keys: "终端按键", busy: "输入繁忙，请重试。",
      left: "左方向键", down: "下方向键", up: "上方向键", right: "右方向键" },
    ar: { heading: "الطرفية", close: "إغلاق الطرفية", keys: "مفاتيح الطرفية",
      busy: "الإدخال مشغول. حاول مرة أخرى.", left: "السهم الأيسر", down: "السهم لأسفل",
      up: "السهم لأعلى", right: "السهم الأيمن" },
  };
  const themes = {
    dark: { background: "#131417", foreground: "#eef0f2", cursor: "#bfd5f5", selectionBackground: "#334d76",
      black: "#252830", red: "#ef858c", green: "#91c89d", yellow: "#e3c282", blue: "#8cb8f3",
      magenta: "#d0a0e9", cyan: "#84c6cb", white: "#e8e9ed" },
    light: { background: "#ffffff", foreground: "#25262b", cursor: "#263d60", selectionBackground: "#d8e6fb",
      black: "#333741", red: "#a82832", green: "#24683a", yellow: "#7c530d", blue: "#275aa1",
      magenta: "#8341a1", cyan: "#226b71", white: "#78808e" },
  };
  const keyMap = { escape: "\x1b", tab: "\t" };
  const arrows = { left: "D", down: "B", up: "A", right: "C" };
  const viewport = document.getElementById("terminal");
  const keys = document.getElementById("keys");
  const control = keys.querySelector("[data-control]");
  const status = document.getElementById("status");
  const close = document.getElementById("close");
  const term = new Terminal({
    fontFamily: "ui-monospace, monospace",
    fontSize: 14,
    lineHeight: 1.2,
    cursorBlink: true,
    scrollback: 2000,
    theme: themes.dark,
  });
  const fit = new FitAddon.FitAddon();
  let port;
  let active = false;
  let ctrl = false;
  let frame = 0;
  let lastGeometry = "";
  let statusText = "";
  let statusTimer;

  term.loadAddon(fit);
  term.open(viewport);
  term.textarea?.setAttribute("autocorrect", "off");
  term.textarea?.setAttribute("autocapitalize", "off");

  function send(type, data = {}) {
    port?.postMessage(JSON.stringify({ type, ...data }));
  }

  function setActive(value) {
    active = value;
    term.options.disableStdin = !value;
    keys.querySelectorAll("button").forEach(button => { button.disabled = !value; });
    if (!value) setCtrl(false);
  }

  function setCtrl(value) {
    ctrl = value;
    control.setAttribute("aria-pressed", String(value));
  }

  function input(data) {
    if (!active || !data) return;
    if (ctrl) {
      setCtrl(false);
      if (/^[ @-_\x61-\x7a]$/.test(data)) data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31);
    }
    // Keep paste as one logical terminal event, but bound each native message.
    for (let cursor = 0; cursor < data.length;) {
      let end = Math.min(cursor + 2048, data.length);
      if (/[\ud800-\udbff]/.test(data.charAt(end - 1)) && end < data.length) end++;
      send("input", { data: data.slice(cursor, end) });
      cursor = end;
    }
  }

  function setTheme(theme) {
    const name = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = name;
    term.options.theme = themes[name];
  }

  function geometry() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!port || viewport.clientWidth < 24 || viewport.clientHeight < 16) return;
      fit.fit();
      const { cols, rows } = term;
      const signature = cols + "x" + rows;
      if (signature === lastGeometry) return;
      lastGeometry = signature;
      send("resize", { cols, rows });
    });
  }

  function configure(data) {
    const language = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(data.locale) ? data.locale : "en";
    const copy = text[language.split("-")[0]] || text.en;
    setTheme(data.theme);
    document.documentElement.lang = language;
    document.title = copy.heading;
    document.getElementById("heading").textContent = copy.heading;
    const path = document.getElementById("workspace");
    path.textContent = data.workspace.split("/").filter(Boolean).at(-1) || "/";
    path.title = data.workspace;
    close.setAttribute("aria-label", copy.close);
    keys.setAttribute("aria-label", copy.keys);
    for (const key of Object.keys(arrows)) keys.querySelector([ "[data-key=", key, "]" ].join("")).setAttribute("aria-label", copy[key]);
    statusText = data.status;
    status.textContent = statusText;
    geometry();
    return copy.busy;
  }

  let busyText = text.en.busy;
  function receive(event) {
    const packet = JSON.parse(event.data);
    switch (packet.type) {
      case "config":
        busyText = configure(packet.data);
        break;
      case "output": {
        const raw = atob(packet.data);
        const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
        term.write(bytes, () => send("rendered"));
        break;
      }
      case "status":
        statusText = packet.data;
        status.textContent = statusText;
        break;
      case "active":
        setActive(packet.data);
        break;
      case "theme":
        setTheme(packet.data);
        break;
      case "busy":
        clearTimeout(statusTimer);
        status.textContent = busyText;
        statusTimer = setTimeout(() => { status.textContent = statusText; }, 2000);
        break;
      default:
        break;
    }
  }

  window.addEventListener("message", function attach(event) {
    if (port || event.data !== "ce-terminal" || event.ports.length !== 1) return;
    port = event.ports[0];
    window.removeEventListener("message", attach);
    port.onmessage = receive;
    send("ready");
  });

  close.addEventListener("click", () => send("close"));
  term.onData(input);
  // Preserve keyboard focus when tapping an auxiliary key.
  keys.addEventListener("pointerdown", event => {
    if (event.target instanceof HTMLButtonElement) event.preventDefault();
  });
  keys.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!active || !button) return;
    const name = button.dataset.key;
    if (button.dataset.control) setCtrl(!ctrl);
    else if (arrows[name]) input((term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[") + arrows[name]);
    else input(keyMap[name]);
    term.focus();
  });
  new ResizeObserver(geometry).observe(viewport);
  window.visualViewport?.addEventListener("resize", geometry);
  setActive(false);
})();
