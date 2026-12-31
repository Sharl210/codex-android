(function () {
  "use strict";

  if (window.__CE_ANDROID_BOOTED__) return;
  window.__CE_ANDROID_BOOTED__ = true;

  var IS_SUBPANEL = Boolean(window.__CE_IS_SUBPANEL__);
  var WORKBENCH_ENABLED = window.__CE_WORKBENCH_ENABLED__ !== false;
  var BRIDGE_TOKEN = window.__CE_BRIDGE_TOKEN__ || "";
  try {
    delete window.__CE_BRIDGE_TOKEN__;
  } catch (_) {
    window.__CE_BRIDGE_TOKEN__ = undefined;
  }

  var INITIAL_THEME = window.__CE_HOST_THEME__ || "dark";
  var currentTheme = INITIAL_THEME === "light" ? "light" : "dark";
  var currentLocale = String(
    window.__CE_HOST_LOCALE__ || document.documentElement.lang || navigator.language || "en"
  ).trim() || "en";
  var langCode = currentLocale.split(/[-_]/)[0].toLowerCase();
  var isAr = langCode === "ar";
  var isEs = langCode === "es";
  var isZh = langCode === "zh";
  var isRtl = /^(ar|he|iw|fa|ur|ps|sd|ug|yi)$/i.test(langCode);

  var currentWorkspace = normalizeWsPath(window.__CE_INITIAL_WORKSPACE__ || "/storage/emulated/0/Documents/Codex");
  var pendingCallbacks = Object.create(null);
  var cbCounter = 0;
  var suppressPopStateCount = 0;
  var overlayHistoryDepth = 0;
  var workbench = null;

  var STRINGS = {
    timedOut: { es: "Tiempo de espera agotado", en: "Timed out", ar: "انتهت مهلة الانتظار" },
    selectWsAria: { es: "Seleccionar carpeta de trabajo", en: "Select workspace folder", ar: "اختيار مجلد العمل" },
    workspaceTitle: { zh: "工作区", es: "Espacio de trabajo", en: "Workspace", ar: "مساحة العمل" },
    wsToastPrefix: { es: "Carpeta: ", en: "Workspace: ", ar: "مجلد العمل: " },
    wsSwitchErr: { es: "No se pudo cambiar la carpeta", en: "Failed to switch folder", ar: "تعذّر تغيير المجلد" },
    newFolder: { es: "Nueva carpeta…", en: "New folder…", ar: "مجلد جديد…" },
    inDirPrefix: { es: "En: ", en: "In: ", ar: "في: " },
    folderNamePlaceholder: { es: "Nombre de la carpeta…", en: "Folder name…", ar: "اسم المجلد…" },
    folderCreateErr: { es: "Error al crear la carpeta", en: "Failed to create folder", ar: "تعذّر إنشاء المجلد" },
    chooseFolder: { es: "Elegir carpeta…", en: "Choose folder…", ar: "اختيار مجلد…" },
    selectFolderTitle: { es: "Seleccionar carpeta", en: "Select folder", ar: "اختيار مجلد" },
    mktTitle: { zh: "Android 原生插件 (ARM64)", es: "Nativos para Android (ARM64)", en: "Built for Android (ARM64)", ar: "مُصمّم لأندرويد (ARM64)" },
    mktSub: {
      zh: "在 Android 上本地运行的 ARM64 MCP 服务与技能",
      es: "Herramientas MCP y habilidades compiladas localmente para ARM64 sin contenedores",
      en: "Native ARM64 MCP servers and skills running locally without containers",
      ar: "خوادم MCP ومهارات أصلية لمعمارية ARM64 تعمل محليًا بدون حاويات"
    },
    mktBusy: {
      zh: "正在下载并安装 ARM64 软件包…",
      es: "Descargando e instalando paquete ARM64…",
      en: "Downloading & installing ARM64 package…",
      ar: "جارٍ تنزيل وتثبيت حزمة ARM64…"
    },
    mktLoading: { zh: "正在加载插件…", en: "Loading plugins…", es: "Cargando complementos…", ar: "جارٍ تحميل الإضافات…" },
    mktLoadError: { zh: "无法加载插件列表", en: "Could not load plugins", es: "No se pudieron cargar los complementos", ar: "تعذّر تحميل الإضافات" },
    mktEmpty: { zh: "没有可用插件", en: "No plugins available", es: "No hay complementos disponibles", ar: "لا توجد إضافات متاحة" },
    mktRetry: { zh: "重试", en: "Retry", es: "Reintentar", ar: "إعادة المحاولة" },
    installedBadge: { zh: " · 已安装", es: " · Instalado", en: " · Installed", ar: " · مُثبّت" },
    uninstall: { zh: "卸载", es: "Desinstalar", en: "Uninstall", ar: "إلغاء التثبيت" },
    bridgeUnavailable: { zh: "Android 桥接不可用", es: "Puente nativo no disponible", en: "Native bridge unavailable", ar: "الجسر الأصلي غير متاح" },
    enabledSuffix: { zh: " 已启用", es: " activado", en: " enabled", ar: " مُفعّل" },
    disabledSuffix: { zh: " 已停用", es: " desactivado", en: " disabled", ar: " مُعطّل" },
    uninstalledSuffix: { zh: " 已卸载", es: " desinstalado", en: " uninstalled", ar: " تم إلغاء تثبيته" },
    installErr: { zh: "安装失败", es: "Error al instalar", en: "Install failed", ar: "فشل التثبيت" },
    pluginUpdateErr: { zh: "更新插件失败", es: "Error al actualizar complemento", en: "Plugin update failed", ar: "فشل تحديث الإضافة" },
    uninstallErr: { zh: "卸载失败", es: "Error al desinstalar", en: "Uninstall failed", ar: "فشل إلغاء التثبيت" },
    close: { zh: "关闭", es: "Cerrar", en: "Close", ar: "إغلاق" },
    back: { zh: "返回", es: "Atrás", en: "Back", ar: "رجوع" },
    androidPicker: { es: "Selector nativo de Android", en: "Android System Picker", ar: "منتقي ملفات أندرويد" },
    pickerUnavailable: { es: "Selector no disponible", en: "Picker unavailable", ar: "المنتقي غير متاح" },
    useFolder: { es: "Usar esta carpeta", en: "Use folder", ar: "استخدام هذا المجلد" },
    copy: { zh:"复制", en:"Copy", es:"Copiar", ar:"نسخ" },
    copied: { zh:"已复制", en:"Copied", es:"Copiado", ar:"تم النسخ" },
    copyError: { zh:"复制失败，请重试", en:"Copy failed", es:"No se pudo copiar", ar:"تعذر النسخ" },
    save: { zh:"保存", es: "Guardar", en: "Save", ar: "حفظ" },
    savedPrefix: { zh:"已保存 ", es: "Guardado ", en: "Saved ", ar: "تم حفظ " },
    saveErr: { zh:"保存失败，请重试", es: "Error al guardar", en: "Save failed", ar: "فشل الحفظ" },
    attachFolder: { es: "Adjuntar carpeta", en: "Attach folder", ar: "إرفاق مجلد" },
    fileTooLargePrefix: { es: "Archivo mayor de 11 MB: ", en: "File exceeds 11 MB: ", ar: "الملف يتجاوز 11 ميجابايت: " },
    otaChecking: { zh: "正在检查更新…", es: "Comprobando GitHub Releases…", en: "Checking GitHub Releases…", ar: "جارٍ التحقق من إصدارات GitHub…" },
    otaDownloadingPrefix: { zh: "正在下载 v", es: "Descargando v", en: "Downloading v", ar: "جارٍ تنزيل v" },
    otaReadyPrefix: { zh: "新版本 v", es: "Nueva versión v", en: "New release v", ar: "الإصدار الجديد v" },
    otaReadySuffix: { zh: " 已可安装", es: " verificada y lista para instalar", en: " verified and ready to install", ar: " تم التحقق منه وجاهز للتثبيت" },
    otaIdleSuffix: { zh: "通过 GitHub Releases 更新", es: "Actualizaciones vía GitHub Releases", en: "GitHub Releases OTA", ar: "تحديثات هوائية عبر GitHub Releases" },
    otaTitle: { zh: "Codex 应用更新", es: "Actualizaciones de Codex", en: "Codex App Updates", ar: "تحديثات تطبيق Codex" },
    otaInstallVerPrefix: { zh: "安装 v", es: "Instalar v", en: "Install v", ar: "تثبيت v" },
    otaCheckBtn: { zh: "检查更新", es: "Buscar actualizaciones", en: "Check for updates", ar: "التحقق من التحديثات" },
    otaBannerPrefix: { zh: "新版本 v", es: "Actualización v", en: "Update v", ar: "التحديث v" },
    otaBannerSuffix: { zh: " 已就绪", es: " lista", en: " ready", ar: " جاهز" },
    installBtn: { zh: "安装", es: "Instalar", en: "Install", ar: "تثبيت" },
    changesTitle: { zh: "更新内容", es: "Diferencias", en: "Changes", ar: "التغييرات" }
  };

  function t(key) {
    var entry = STRINGS[key];
    if (!entry) return key;
    if (isZh && entry.zh) return entry.zh;
    if (isAr && entry.ar) return entry.ar;
    if (isEs && entry.es) return entry.es;
    return entry.en || entry.es || key;
  }

  function applyDocumentDirection() {
    if (!document.documentElement) return;
    if (!document.documentElement.getAttribute("lang")) {
      document.documentElement.setAttribute("lang", currentLocale);
    }
    if (isRtl) {
      document.documentElement.setAttribute("dir", "rtl");
    }
  }

  function normalizeWsPath(p) {
    var s = String(p || "").trim().replace(/\\/g, "/");
    if (!s) return "/storage/emulated/0/Documents/Codex";
    s = s.replace(/^\/sdcard(?=\/|$)/, "/storage/emulated/0");
    if (s.length > 1) s = s.replace(/\/+$/, "");
    return s || "/";
  }

  function basename(p) {
    if (!p || p === "/") return "/";
    var clean = String(p).replace(/\/+$/, "");
    var idx = clean.lastIndexOf("/");
    return idx >= 0 ? clean.slice(idx + 1) : clean;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function nextCallbackId(prefix) {
    return (prefix || "ce_cb_") + (++cbCounter) + "_" + Date.now();
  }

  function handlePluginOpDone(cbId, resJson) {
    var fn = pendingCallbacks[cbId];
    if (fn) {
      delete pendingCallbacks[cbId];
      var parsed = {};
      try { parsed = typeof resJson === "string" ? JSON.parse(resJson) : (resJson || {}); } catch (_) {}
      fn(parsed);
    }
  }
  window.__ceOnPluginOpDone = handlePluginOpDone;

  function handleDirectoryPicked(cbId, pickedPath) {
    var fn = pendingCallbacks[cbId];
    if (fn) {
      delete pendingCallbacks[cbId];
      fn(pickedPath || "");
    }
  }
  window.__ceOnDirectoryPicked = handleDirectoryPicked;

  function getBridge() {
    return window.Android || window.AndroidBridge || null;
  }

  function registerTimedCallback(prefix, timeoutMs, onResult, fallbackVal) {
    var cbId = nextCallbackId(prefix);
    var timer = setTimeout(function () {
      if (pendingCallbacks[cbId]) {
        delete pendingCallbacks[cbId];
        if (onResult) onResult(fallbackVal);
      }
    }, timeoutMs);
    pendingCallbacks[cbId] = function (res) {
      clearTimeout(timer);
      if (onResult) onResult(res);
    };
    return cbId;
  }

  // Same-origin RPC bridge so Official Codex Settings subpanel iframe can invoke AndroidBridge securely
  if (!IS_SUBPANEL) {
    window.__CE_HOST_RPC__ = {
      openUrl: function (url) {
        var b = getBridge();
        if (b && typeof b.openUrlAuth === "function" && BRIDGE_TOKEN) {
          b.openUrlAuth(BRIDGE_TOKEN, url);
        } else {
          window.open(url, "_blank");
        }
      },
      hasDirectoryPicker: function () {
        var b = getBridge();
        return Boolean(b && typeof b.pickProjectDirectoryAuth === "function" && BRIDGE_TOKEN);
      },
      pickDirectory: function (cb) {
        var b = getBridge();
        if (b && typeof b.pickProjectDirectoryAuth === "function" && BRIDGE_TOKEN) {
          var cbId = registerTimedCallback("dir_", 120000, function (picked) {
            if (cb) cb(picked || "");
          }, "");
          b.pickProjectDirectoryAuth(BRIDGE_TOKEN, cbId);
          return true;
        }
        return false;
      },
      checkPluginUpdates: function(cb) {
        var b=getBridge();
        if(!b || typeof b.checkPluginUpdatesAsync!=="function"||!BRIDGE_TOKEN)return false;
        b.checkPluginUpdatesAsync(BRIDGE_TOKEN,registerTimedCallback("updates_",60000,cb,{ok:false}));
        return true;
      },
      installPlugin: function (name, archiveUrl, version, sha256, cb) {
        var b = getBridge();
        if (b && typeof b.installMarketplacePluginAsync === "function" && BRIDGE_TOKEN) {
          var cbId = registerTimedCallback("inst_", 120000, function (res) {
            if (cb) cb(res || { ok: false, error: t("timedOut") });
          }, { ok: false, error: t("timedOut") });
          b.installMarketplacePluginAsync(
            BRIDGE_TOKEN,
            cbId,
            name,
            archiveUrl || "",
            sha256 || "",
            "android-arm64",
            version || "1.0.0"
          );
          return true;
        }
        return false;
      },
      togglePlugin: function (name, enable, cb) {
        var b = getBridge();
        if (b && typeof b.toggleAndroidPluginAsync === "function" && BRIDGE_TOKEN) {
          var cbId = registerTimedCallback("tog_", 60000, function (res) {
            if (cb) cb(res || { ok: false });
          }, { ok: false });
          b.toggleAndroidPluginAsync(BRIDGE_TOKEN, cbId, name, Boolean(enable));
          return true;
        }
        return false;
      },
      uninstallPlugin: function (name, cb) {
        var b = getBridge();
        if (b && typeof b.uninstallMarketplacePluginAsync === "function" && BRIDGE_TOKEN) {
          var cbId = registerTimedCallback("uninst_", 60000, function (res) {
            if (cb) cb(res || { ok: false });
          }, { ok: false });
          b.uninstallMarketplacePluginAsync(BRIDGE_TOKEN, cbId, name);
          return true;
        }
        return false;
      },
      getUpdateState: function () {
        var b = getBridge();
        if (b && typeof b.getUpdateStateJson === "function") {
          try {
            return JSON.parse(b.getUpdateStateJson() || '{"type":"idle"}');
          } catch (_) {}
        }
        return { type: "idle" };
      },
      checkForUpdates: function (manual) {
        var b = getBridge();
        if (b && typeof b.checkForAppUpdates === "function") {
          try {
            b.checkForAppUpdates(Boolean(manual));
            return true;
          } catch (_) {}
        }
        return false;
      },
      applyUpdate: function () {
        var b = getBridge();
        if (b && typeof b.applyAppUpdateAuth === "function" && BRIDGE_TOKEN) {
          try {
            b.applyAppUpdateAuth(BRIDGE_TOKEN);
            return true;
          } catch (_) {}
        }
        return false;
      },
      notifyWorkspaceChanged: function (ws) {
        setWorkspaceState(ws);
      }
    };
  }

  function getHostRpc() {
    try {
      if (window.__CE_HOST_RPC__) return window.__CE_HOST_RPC__;
      if (window.top && window.top.__CE_HOST_RPC__) return window.top.__CE_HOST_RPC__;
    } catch (_) {}
    return null;
  }

  function applyResolvedTheme(mode) {
    currentTheme = mode === "light" ? "light" : "dark";
    window.__CE_RESOLVED_THEME__ = currentTheme;
    document.documentElement.style.colorScheme=currentTheme;
    document.documentElement.setAttribute("data-ce-theme", currentTheme);
    document.documentElement.setAttribute("data-vscode-theme-kind", currentTheme === "light" ? "vscode-light" : "vscode-dark");
    document.body.classList.remove("vscode-dark", "vscode-light");
    document.body.classList.add(currentTheme === "light" ? "vscode-light" : "vscode-dark");
    if (!IS_SUBPANEL) {

      var b = getBridge();
      if (b && typeof b.onVisualThemeChanged === "function") {
        try { b.onVisualThemeChanged(currentTheme); } catch (_) {}
      }
      if (subFrameEl && subFrameEl.contentWindow && subFrameEl.contentWindow.__ceApplyThemeFromParent) {
        try { subFrameEl.contentWindow.__ceApplyThemeFromParent(currentTheme); } catch (_) {}
      }
    }
  }
  window.__ceApplyThemeFromParent = applyResolvedTheme;
  window.__ceSiteItem=(scope,key,info)=>new Promise((resolve,reject)=>{
    const id="cookie_"+crypto.randomUUID();
    pendingCallbacks[id]=resolve;
    if(!getBridge()?.siteItem?.(BRIDGE_TOKEN,id,scope,key,info)){
      delete pendingCallbacks[id];reject(Error("unavailable"));
    }
  });
  window.__cePasswords=(scope,url)=>getBridge()?.browserPasswords?.(BRIDGE_TOKEN,scope,/^https?:/.test(url)?new URL(url).origin:"");
  window.__cePageKeyboard=()=>getBridge()?.pageKeyboard?.(BRIDGE_TOKEN);

  window.__ceOnSystemThemeChanged = function () {
    if (window.__CE_RESOLVED_THEME__) {
      applyResolvedTheme(window.__CE_RESOLVED_THEME__);
    }
  };

  function apiGet(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function apiPost(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function pushOverlayHistory(kind) {
    try {
      window.history.pushState({ __ceOverlay: kind }, "", window.location.href);
      overlayHistoryDepth++;
    } catch (_) {}
  }

  function popOverlayHistory() {
    if (overlayHistoryDepth <= 0) return;
    overlayHistoryDepth--;
    suppressPopStateCount++;
    try {
      window.history.back();
    } catch (_) {
      suppressPopStateCount = Math.max(0, suppressPopStateCount - 1);
    }
  }

  var SVG = {
    folder14: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" style="flex-shrink:0"><path d="M2 4.2C2 3.54 2.54 3 3.2 3H6.15C6.47 3 6.78 3.13 7 3.35L7.85 4.2H12.8C13.46 4.2 14 4.74 14 5.4V11.8C14 12.46 13.46 13 12.8 13H3.2C2.54 13 2 12.46 2 11.8V4.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    folderPlus15: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" style="flex-shrink:0"><path d="M2 4.2C2 3.54 2.54 3 3.2 3H6.15L7.85 4.2H12.8C13.46 4.2 14 4.74 14 5.4V11.8C14 12.46 13.46 13 12.8 13H3.2C2.54 13 2 12.46 2 11.8V4.2Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/><path d="M8 6.8V10.4M6.2 8.6H9.8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>',
    folderOpen15: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" style="flex-shrink:0"><path d="M2 4.2C2 3.54 2.54 3 3.2 3H6.1L7.6 4.2H12.8C13.46 4.2 14 4.74 14 5.4V6.5M2 4.2V12L3.6 7.2H14.3L12.7 12H2Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>',
    chevDown11: '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;opacity:0.7"><path d="M4.25 6.25L8 10L11.75 6.25" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevRight14: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" style="flex-shrink:0"><path d="M6 4L10 8L6 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check14: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" style="flex-shrink:0"><path d="M3.5 8.4L6.6 11.5L12.6 4.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close16: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    back16: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    up15: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 12.5V3.5M8 3.5L4.5 7M8 3.5L11.5 7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pluginIcon: function (kind) {
      if (kind === "github") {
        return '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>';
      }
      if (kind === "doc") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M5.5 2.5H11.8L15.5 6.2V16.3C15.5 16.96 14.96 17.5 14.3 17.5H5.5C4.84 17.5 4.3 16.96 4.3 16.3V3.7C4.3 3.04 4.84 2.5 5.5 2.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M11.5 2.6V6.5H15.4M7.2 10.2H12.6M7.2 13.2H11.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
      if (kind === "hub") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.4"/><circle cx="4.2" cy="5.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><circle cx="15.8" cy="5.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><circle cx="4.2" cy="14.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><circle cx="15.8" cy="14.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><path d="M5.7 6.5L8.2 8.5M14.3 6.5L11.8 8.5M5.7 13.5L8.2 11.5M14.3 13.5L11.8 11.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
      }
      if (kind === "binary") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M14 3V9M11 6H17M6 11V17" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
      }
      if (kind === "terminal") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5" stroke="currentColor" stroke-width="1.4"/><path d="M6 7.5L9 10L6 12.5M10.5 12.5H14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
      if (kind === "gamepad") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="2" y="5.5" width="16" height="9.5" rx="4.5" stroke="currentColor" stroke-width="1.4"/><path d="M6.5 8.5V12M4.75 10.25H8.25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="13" cy="9.2" r="1" fill="currentColor"/><circle cx="14.8" cy="11" r="1" fill="currentColor"/></svg>';
      }
      if (kind === "cube") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 2.5L16.8 6.4V13.6L10 17.5L3.2 13.6V6.4L10 2.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 10V17.5M10 10L16.8 6.4M10 10L3.2 6.4" stroke="currentColor" stroke-width="1.35"/></svg>';
      }
      if (kind === "video") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="2.5" y="4.5" width="11" height="11" rx="2.2" stroke="currentColor" stroke-width="1.4"/><path d="M13.5 8.4L17.5 6V14L13.5 11.6" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      }
      if (kind === "sparkles") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 2.5L11.7 7.6L16.8 9.3L11.7 11L10 16.1L8.3 11L3.2 9.3L8.3 7.6L10 2.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      }
      if (kind === "globe") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.4"/><path d="M3.2 10H16.8M10 3C11.9 5 12.8 7.4 12.8 10C12.8 12.6 11.9 15 10 17C8.1 15 7.2 12.6 7.2 10C7.2 7.4 8.1 5 10 3Z" stroke="currentColor" stroke-width="1.3"/></svg>';
      }
      if (kind === "shield") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 2.5L16.2 5V9.8C16.2 13.7 13.5 16.4 10 17.6C6.5 16.4 3.8 13.7 3.8 9.8V5L10 2.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.5 10L9.3 11.8L12.8 8.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
      if (kind === "scissors") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="6" cy="6" r="2.3" stroke="currentColor" stroke-width="1.4"/><circle cx="6" cy="14" r="2.3" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.4L16.5 14.5M8 12.6L16.5 5.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
      }
      if (kind === "flask") {
        return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M7.5 3H12.5M8.5 3V7.4L4.2 14.6C3.7 15.5 4.3 16.6 5.4 16.6H14.6C15.7 16.6 16.3 15.5 15.8 14.6L11.5 7.4V3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 12.5H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
      }
      return '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="5" y="2.5" width="10" height="15" rx="2.2" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="14.7" r="0.9" fill="currentColor"/></svg>';
    }
  };

  function injectStyles() {
    if (document.getElementById("ce-native-styles")) return;
    var st = document.createElement("style");
    st.id = "ce-native-styles";
    st.textContent = [
      /* Pure Official Codex Edge-to-Edge */
      "body > #root { position: fixed; inset: 0; width: 100%; height: 100%; }",

      /* 1. Native Composer Workspace Pill (44px accessible hit area via ::after while keeping native compact row height) */
      ".ce-composer-ws-slot { display: inline-flex; align-items: center; gap: 5px; min-width: 0; flex-shrink: 1; }",
      ".ce-cmp-div { width: 1px; height: 13px; background: rgba(128, 128, 128, 0.24); flex-shrink: 0; margin: 0 1px; }",
      ".ce-cmp-ws-btn { position: relative; display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; border: none; border-radius: 9999px; background: transparent; color: var(--vscode-descriptionForeground, #9b9b9b); font-family: inherit; font-size: 13px; font-weight: 400; line-height: 1; cursor: pointer; min-width: 0; max-width: 152px; transition: background 0.12s ease, color 0.12s ease; }",
      ".ce-cmp-ws-btn::after { content: ''; position: absolute; inset: -8px -4px; }",
      ".ce-cmp-ws-btn:hover, .ce-cmp-ws-btn.open { background: rgba(128, 128, 128, 0.12); color: var(--vscode-foreground, #ececec); }",
      ".ce-cmp-ws-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; direction: ltr; }",

      /* Native OpenAI Radix-Style Floating Workspace Popover */
      "#ce-ws-popover { position: fixed; z-index: 9500; min-width: 244px; max-width: min(316px, calc(100vw - 24px)); padding: 5px; border-radius: 14px; background: #1f1f1f; color: #ececec; border: 1px solid rgba(255, 255, 255, 0.10); box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55); font-family: var(--vscode-font-family, -apple-system, sans-serif); font-size: 13.5px; display: none; flex-direction: column; gap: 1px; transform-origin: bottom left; animation: cePopIn 0.12s cubic-bezier(0.16, 1, 0.3, 1); box-sizing: border-box; }",
      "html[dir='rtl'] #ce-ws-popover { transform-origin: bottom right; }",
      "html[data-ce-theme='light'] #ce-ws-popover { background: #ffffff; color: #0d0d0d; border-color: rgba(0, 0, 0, 0.10); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16); }",
      "#ce-ws-popover.open { display: flex; }",
      "@keyframes cePopIn { from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }",
      ".ce-pop-sec { padding: 6px 10px 4px; font-size: 11.5px; font-weight: 500; color: #8e8e8e; user-select: none; text-align: start; }",
      ".ce-pop-list { max-height: 210px; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; -webkit-overflow-scrolling: touch; }",
      ".ce-pop-item { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 40px; padding: 0 10px; border: none; border-radius: 9px; background: transparent; color: inherit; font: inherit; font-size: 13.5px; text-align: start; cursor: pointer; box-sizing: border-box; }",
      ".ce-pop-item:hover, .ce-pop-item:active { background: rgba(128, 128, 128, 0.14); }",
      ".ce-pop-item-lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".ce-pop-sep { height: 1px; margin: 4px 6px; background: rgba(128, 128, 128, 0.16); }",
      ".ce-pop-inline-box { padding: 6px 8px; display: flex; flex-direction: column; gap: 6px; }",
      ".ce-pop-hint { font-size: 11px; color: #8e8e8e; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: ltr; text-align: start; }",
      ".ce-pop-inp { width: 100%; min-height: 38px; box-sizing: border-box; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(128, 128, 128, 0.28); background: rgba(0, 0, 0, 0.22); color: inherit; font: inherit; font-size: 13.5px; outline: none; text-align: start; }",
      "html[data-ce-theme='light'] .ce-pop-inp { background: rgba(0, 0, 0, 0.04); }",
      ".ce-pop-inp:focus { border-color: #ececec; }",
      "html[data-ce-theme='light'] .ce-pop-inp:focus { border-color: #0d0d0d; }",

      /* 2. Native OpenAI Card-Tile ARM64 Marketplace inside Codex Settings (MCP / Plugins) */
      "#ce-arm64-market-section { margin-top: 22px; padding-bottom: 28px; display: flex; flex-direction: column; gap: 10px; font-family: inherit; }",
      ".ce-mkt-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 2px; }",
      ".ce-mkt-title-wrap { display: inline-flex; align-items: center; gap: 8px; }",
      ".ce-mkt-title { font-size: 13.5px; font-weight: 500; color: var(--vscode-foreground, #ececec); }",
      ".ce-mkt-count { display: inline-flex; align-items: center; justify-content: center; padding: 1px 7px; border-radius: 999px; font-size: 11.5px; background: rgba(128, 128, 128, 0.16); color: var(--vscode-descriptionForeground, #9b9b9b); }",
      ".ce-mkt-sub { font-size: 12.5px; color: var(--vscode-descriptionForeground, #9b9b9b); margin: -4px 0 4px; text-align: start; }",
      ".ce-mkt-grid { display: flex; flex-direction: column; gap: 8px; }",
      ".ce-mkt-card { border-radius: 16px; border: 1px solid rgba(255, 255, 255, 0.09); background: rgba(255, 255, 255, 0.015); transition: background 0.14s ease, border-color 0.14s ease; overflow: hidden; }",
      "html[data-ce-theme='light'] .ce-mkt-card { border-color: rgba(0, 0, 0, 0.09); background: rgba(0, 0, 0, 0.015); }",
      ".ce-mkt-card:hover { background: rgba(128, 128, 128, 0.06); }",
      ".ce-mkt-row { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 12px 14px; cursor: pointer; user-select: none; box-sizing: border-box; }",
      ".ce-mkt-ico { width: 36px; height: 36px; border-radius: 10px; background: rgba(128, 128, 128, 0.12); color: var(--vscode-foreground, #ececec); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }",
      ".ce-mkt-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; text-align: start; }",
      ".ce-mkt-name-row { display: flex; align-items: center; gap: 6px; min-width: 0; }",
      ".ce-mkt-name { font-size: 14px; font-weight: 500; color: var(--vscode-foreground, #ececec); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".ce-mkt-desc { font-size: 12.5px; color: var(--vscode-descriptionForeground, #9b9b9b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".ce-mkt-right { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }",
      /* Exact OpenAI Pill Switch with 44px touch target via ::before (direction:ltr keeps thumb physics identical in RTL) */
      ".ce-switch { direction: ltr; position: relative; width: 36px; height: 20px; border-radius: 999px; border: 1.5px solid rgba(255, 255, 255, 0.36); background: transparent; padding: 0; cursor: pointer; transition: background 0.16s ease, border-color 0.16s ease; flex-shrink: 0; }",
      ".ce-switch::before { content: ''; position: absolute; inset: -12px -6px; }",
      "html[data-ce-theme='light'] .ce-switch { border-color: rgba(0, 0, 0, 0.32); }",
      ".ce-switch-thumb { position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: #ececec; transition: transform 0.16s cubic-bezier(0.16, 1, 0.3, 1), background 0.16s ease; }",
      "html[data-ce-theme='light'] .ce-switch-thumb { background: #555555; }",
      ".ce-switch.on { background: #ececec; border-color: #ececec; }",
      ".ce-switch.on .ce-switch-thumb { background: #0d0d0d; transform: translateX(16px); }",
      "html[data-ce-theme='light'] .ce-switch.on { background: #0d0d0d; border-color: #0d0d0d; }",
      "html[data-ce-theme='light'] .ce-switch.on .ce-switch-thumb { background: #ffffff; transform: translateX(16px); }",
      "@keyframes ceSpin { to { transform: rotate(360deg); } }",
      ".ce-spinner { width: 16px; height: 16px; border: 1.8px solid rgba(128,128,128,0.3); border-top-color: currentColor; border-radius: 50%; animation: ceSpin 0.7s linear infinite; }",
      ".ce-mkt-chev { color: var(--vscode-descriptionForeground, #9b9b9b); opacity: 0.55; transition: transform 0.15s ease; display: inline-flex; }",
      "html[dir='rtl'] .ce-mkt-chev svg, html[dir='rtl'] .ce-sub-back svg { transform: scaleX(-1); }",
      ".ce-mkt-card.expanded .ce-mkt-chev { transform: rotate(90deg); }",
      "html[dir='rtl'] .ce-mkt-card.expanded .ce-mkt-chev { transform: rotate(-90deg); }",
      ".ce-mkt-detail { display: none; padding-top: 0; padding-bottom: 12px; padding-inline-start: 62px; padding-inline-end: 14px; font-size: 12.5px; line-height: 1.45; color: var(--vscode-descriptionForeground, #9b9b9b); text-align: start; }",
      ".ce-mkt-card.expanded .ce-mkt-detail { display: block; }",
      ".ce-mkt-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }",

      /* Sub-panel Slide-Over Sheet & Minimal Native Modals */
      "#ce-subpanel-sheet { position: fixed; inset: 0; z-index: 8800; background: var(--ce-bg-primary); display: none; flex-direction: column; }",
      "#ce-subpanel-sheet.open { display: flex; }",
      ".ce-sub-hdr { display: flex; align-items: center; justify-content: space-between; height: 44px; padding: 0 12px; background: var(--ce-bg-primary); border-bottom: 1px solid var(--ce-border); font-family: var(--vscode-font-family); font-size: 13.5px; font-weight: 500; flex-shrink: 0; }",
      ".ce-sub-back { display: inline-flex; align-items: center; gap: 5px; min-height: 36px; padding-top: 0; padding-bottom: 0; padding-inline-start: 8px; padding-inline-end: 12px; border-radius: 999px; border: 1px solid var(--ce-border); background: transparent; color: var(--ce-fg-primary); font: inherit; font-size: 12.5px; cursor: pointer; }",
      ".ce-sub-back:hover { background: var(--ce-bg-hover); }",
      "#ce-subpanel-frame { flex: 1; width: 100%; border: none; background: var(--ce-bg-primary); }",
      "#ce-dialog-backdrop { position: fixed; inset: 0; z-index: 9600; background: rgba(0, 0, 0, 0.55); display: none; align-items: center; justify-content: center; padding: 16px; box-sizing: border-box; }",
      "#ce-dialog-backdrop.open { display: flex; }",
      "#ce-dialog-box { width: 100%; max-width: 520px; max-height: min(84dvh, 640px); background: #1f1f1f; color: #ececec; border: 1px solid rgba(255, 255, 255, 0.10); border-radius: 16px; box-shadow: 0 16px 44px rgba(0, 0, 0, 0.55); display: flex; flex-direction: column; overflow: hidden; font-family: var(--vscode-font-family); font-size: 13px; text-align: start; }",
      "html[data-ce-theme='light'] #ce-dialog-box { background: #ffffff; color: #0d0d0d; border-color: rgba(0, 0, 0, 0.10); }",
      ".ce-dlg-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 8px 12px; border-bottom: 1px solid rgba(128, 128, 128, 0.16); box-sizing: border-box; }",
      ".ce-dlg-close { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: none; border-radius: 999px; background: transparent; color: inherit; cursor: pointer; }",
      ".ce-dlg-close:hover { background: rgba(128, 128, 128, 0.12); }",
      ".ce-dlg-body { flex: 1; overflow-y: auto; padding: 14px; -webkit-overflow-scrolling: touch; }",
      ".ce-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font: inherit; font-size: 12.5px; font-weight: 500; min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(128, 128, 128, 0.28); background: transparent; color: inherit; cursor: pointer; box-sizing: border-box; }",
      ".ce-btn:hover { background: rgba(128, 128, 128, 0.12); }",
      ".ce-btn.primary { background: #ececec; border-color: transparent; color: #0d0d0d; }",
      "html[data-ce-theme='light'] .ce-btn.primary { background: #0d0d0d; color: #ffffff; }",
      ".ce-ws-row { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 0 10px; border-radius: 9px; cursor: pointer; }",
      ".ce-ws-row:hover { background: rgba(128, 128, 128, 0.12); }",
      ".ce-editor-area { width: 100%; min-height: 300px; box-sizing: border-box; padding: 10px; border-radius: 10px; border: 1px solid rgba(128, 128, 128, 0.24); background: rgba(0,0,0,0.2); color: inherit; font-family: var(--vscode-editor-font-family); font-size: 12px; line-height: 1.45; resize: vertical; outline: none; direction: ltr; text-align: left; }",
      "#ce-toast { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 9900; background: #262626; color: #ececec; border: 1px solid rgba(255,255,255,0.12); border-radius: 999px; padding: 7px 14px; font-family: var(--vscode-font-family); font-size: 12.5px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); opacity: 0; pointer-events: none; transition: opacity 0.16s ease; max-width: calc(100vw - 32px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      "#ce-toast.visible { opacity: 1; }"
    ].join("\n");
    document.head.appendChild(st);
  }

  var toastEl = null;
  var toastTimer = null;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.id = "ce-toast";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("visible"); }, 2500);
  }

  // ---------------------------------------------------------------------------
  // 1. Native Composer Workspace Pill & Floating Radix-Style Popover
  // ---------------------------------------------------------------------------
  var activeAnchorBtnEl = null;
  var wsPopoverEl = null;
  var viewportRepositionHandler = null;

  function setWorkspaceState(ws) {
    if (ws) currentWorkspace = normalizeWsPath(ws);
    if (workbench) workbench.setWorkspace(currentWorkspace);
    var labels = document.querySelectorAll(".ce-cmp-ws-lbl");
    for (var i = 0; i < labels.length; i++) {
      labels[i].textContent = basename(currentWorkspace);
    }
    var btns = document.querySelectorAll(".ce-cmp-ws-btn[data-ce-ws-trigger='1']");
    for (var j = 0; j < btns.length; j++) {
      btns[j].title = currentWorkspace;
    }
  }

  function findLeadingRowInContainer(leading) {
    if (!leading) return null;
    for (var i = 0; i < leading.children.length; i++) {
      var ch = leading.children[i];
      if (ch.classList.contains("ce-composer-ws-slot")) continue;
      if (ch.classList.contains("flex") || ch.classList.contains("inline-flex")) {
        return ch;
      }
      var st = window.getComputedStyle(ch);
      if (st.display === "flex" || st.display === "inline-flex") {
        return ch;
      }
    }
    var btn = leading.querySelector("button:not([data-ce-ws-trigger='1'])");
    if (btn && btn.parentElement && leading.contains(btn.parentElement)) {
      return btn.parentElement;
    }
    return leading;
  }

  function createWorkspaceSlotNode() {
    var slot = document.createElement("span");
    slot.className = "ce-composer-ws-slot";
    slot.addEventListener("pointerdown", function (ev) {
      ev.stopPropagation();
    });

    var div = document.createElement("span");
    div.className = "ce-cmp-div";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ce-cmp-ws-btn";
    btn.setAttribute("data-ce-ws-trigger", "1");
    btn.setAttribute("aria-label", t("selectWsAria"));
    btn.title = currentWorkspace;
    btn.innerHTML = SVG.folder14;

    var lbl = document.createElement("span");
    lbl.className = "ce-cmp-ws-lbl";
    lbl.textContent = basename(currentWorkspace);

    var chev = document.createElement("span");
    chev.style.display = "inline-flex";
    chev.innerHTML = SVG.chevDown11;

    btn.appendChild(lbl);
    btn.appendChild(chev);

    btn.onclick = function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleWorkspacePopover(btn);
    };

    slot.appendChild(div);
    slot.appendChild(btn);
    return slot;
  }

  function ensureComposerWorkspaceSlot() {
    if (IS_SUBPANEL) return;
    var leadings = document.querySelectorAll("[data-composer-leading-controls]");
    for (var i = 0; i < leadings.length; i++) {
      var leadingRow = findLeadingRowInContainer(leadings[i]);
      if (!leadingRow) continue;
      if (!leadingRow.querySelector(".ce-composer-ws-slot")) {
        leadingRow.appendChild(createWorkspaceSlotNode());
      }
    }
  }

  function detachViewportListeners() {
    if (!viewportRepositionHandler) return;
    window.removeEventListener("resize", viewportRepositionHandler);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", viewportRepositionHandler);
      window.visualViewport.removeEventListener("scroll", viewportRepositionHandler);
    }
    viewportRepositionHandler = null;
  }

  function closeWorkspacePopover() {
    detachViewportListeners();
    if (wsPopoverEl && wsPopoverEl.classList.contains("open")) {
      wsPopoverEl.classList.remove("open");
      wsPopoverEl.innerHTML = "";
    }
    if (activeAnchorBtnEl) {
      activeAnchorBtnEl.classList.remove("open");
      activeAnchorBtnEl = null;
    }
  }

  function isExistingConversationView() {
    if (document.querySelector("[data-message-author-role], [data-turn-id]")) {
      return true;
    }
    if (document.querySelector("[data-docked-chat-toolbar] button[aria-label]")) {
      var ph = document.querySelector("[contenteditable='true'][data-placeholder], [data-placeholder]");
      if (ph) {
        var ptxt = ph.getAttribute("data-placeholder") || "";
        if (
          ptxt.indexOf("seguimiento") !== -1 ||
          ptxt.indexOf("follow-up") !== -1 ||
          ptxt.indexOf("متابعة") !== -1
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function activatePickedWorkspace(targetPath) {
    var norm = normalizeWsPath(targetPath);
    var changed = norm !== currentWorkspace;
    var wasInThread = isExistingConversationView();
    closeWorkspacePopover();
    setWorkspaceState(norm);
    apiPost("/api/workspaces/select", { workspace: norm }).then(function (r) {
      if (r && r.activeWorkspace) setWorkspaceState(r.activeWorkspace);
      if (changed && wasInThread) {
        apiPost("/api/sessions/new", {}).catch(function () {});
      }
      showToast(t("wsToastPrefix") + basename(norm));
    }).catch(function () {
      showToast(t("wsSwitchErr"));
    });
  }

  function toggleWorkspacePopover(anchorBtn) {
    if (!wsPopoverEl) {
      wsPopoverEl = document.createElement("div");
      wsPopoverEl.id = "ce-ws-popover";
      document.body.appendChild(wsPopoverEl);
      document.addEventListener("pointerdown", function (ev) {
        if (!wsPopoverEl || !wsPopoverEl.classList.contains("open")) return;
        if (wsPopoverEl.contains(ev.target)) return;
        if (activeAnchorBtnEl && activeAnchorBtnEl.contains(ev.target)) return;
        closeWorkspacePopover();
      }, true);
    }

    if (wsPopoverEl.classList.contains("open") && activeAnchorBtnEl === anchorBtn) {
      closeWorkspacePopover();
      return;
    }

    detachViewportListeners();
    if (activeAnchorBtnEl) activeAnchorBtnEl.classList.remove("open");
    activeAnchorBtnEl = anchorBtn;
    if (activeAnchorBtnEl) activeAnchorBtnEl.classList.add("open");
    wsPopoverEl.innerHTML = "";

    var sec = document.createElement("div");
    sec.className = "ce-pop-sec";
    sec.textContent = t("workspaceTitle");
    wsPopoverEl.appendChild(sec);

    var listWrap = document.createElement("div");
    listWrap.className = "ce-pop-list";
    wsPopoverEl.appendChild(listWrap);

    function renderWorkspaceItems(workspaces) {
      listWrap.innerHTML = "";
      var seen = Object.create(null);
      var all = [];
      function pushUnique(p) {
        var np = normalizeWsPath(p);
        if (!seen[np]) {
          seen[np] = true;
          all.push(np);
        }
      }
      pushUnique(currentWorkspace);
      (workspaces || []).forEach(function (w) { pushUnique(w.path || w); });

      all.slice(0, 8).forEach(function (p) {
        var isCur = p === currentWorkspace;
        var item = document.createElement("button");
        item.type = "button";
        item.className = "ce-pop-item";
        item.title = p;
        item.innerHTML =
          SVG.folder14 +
          '<span class="ce-pop-item-lbl" dir="ltr">' + escapeHtml(basename(p)) + "</span>" +
          (isCur ? SVG.check14 : "");
        item.onclick = function () { activatePickedWorkspace(p); };
        listWrap.appendChild(item);
      });
    }

    renderWorkspaceItems([]);
    apiGet("/api/workspaces").then(function (data) {
      if (wsPopoverEl.classList.contains("open") && data && data.workspaces) {
        renderWorkspaceItems(data.workspaces);
        repositionPopover();
      }
    }).catch(function () {});

    var sep = document.createElement("div");
    sep.className = "ce-pop-sep";
    wsPopoverEl.appendChild(sep);

    var newFolderContainer = document.createElement("div");
    wsPopoverEl.appendChild(newFolderContainer);

    var newFolderBtn = document.createElement("button");
    newFolderBtn.type = "button";
    newFolderBtn.className = "ce-pop-item";
    newFolderBtn.innerHTML = SVG.folderPlus15 + '<span class="ce-pop-item-lbl">' + escapeHtml(t("newFolder")) + "</span>";
    newFolderBtn.onclick = function () {
      newFolderBtn.style.display = "none";
      var box = document.createElement("div");
      box.className = "ce-pop-inline-box";
      var parentDir = "/storage/emulated/0/Documents";
      var hint = document.createElement("div");
      hint.className = "ce-pop-hint";
      hint.textContent = t("inDirPrefix") + parentDir + "/";
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "ce-pop-inp";
      inp.placeholder = t("folderNamePlaceholder");
      var creating = false;
      inp.onkeydown = function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (creating) return;
          var nm = inp.value.trim();
          if (!nm) return;
          creating = true;
          inp.disabled = true;
          apiPost("/api/workspaces/create", { parentDir: parentDir, name: nm }).then(function (r) {
            if (r && r.ok && r.activeWorkspace) {
              activatePickedWorkspace(r.activeWorkspace);
            } else {
              creating = false;
              inp.disabled = false;
              showToast(t("folderCreateErr"));
            }
          }).catch(function () {
            creating = false;
            inp.disabled = false;
            showToast(t("folderCreateErr"));
          });
        } else if (e.key === "Escape") {
          closeWorkspacePopover();
        }
      };
      box.appendChild(hint);
      box.appendChild(inp);
      newFolderContainer.appendChild(box);
      repositionPopover();
      setTimeout(function () { inp.focus(); }, 20);
    };
    wsPopoverEl.appendChild(newFolderBtn);

    var browseBtn = document.createElement("button");
    browseBtn.type = "button";
    browseBtn.className = "ce-pop-item";
    browseBtn.innerHTML = SVG.folderOpen15 + '<span class="ce-pop-item-lbl">' + escapeHtml(t("chooseFolder")) + "</span>";
    browseBtn.onclick = function () {
      closeWorkspacePopover();
      var rpc = getHostRpc();
      openFolderBrowserModal(t("selectFolderTitle"), function (picked) {
        if (picked) activatePickedWorkspace(picked);
      }, rpc);
    };
    wsPopoverEl.appendChild(browseBtn);

    wsPopoverEl.classList.add("open");

    function repositionPopover() {
      if (!activeAnchorBtnEl || !wsPopoverEl.classList.contains("open")) return;
      var vv = window.visualViewport;
      var viewTop = vv ? vv.offsetTop : 0;
      var viewW = vv ? vv.width : window.innerWidth;
      var viewH = vv ? vv.height : window.innerHeight;
      var viewBottom = viewTop + viewH;

      var maxH = Math.max(160, viewH - 24);
      wsPopoverEl.style.maxHeight = Math.round(maxH) + "px";

      var r = activeAnchorBtnEl.getBoundingClientRect();
      var pr = wsPopoverEl.getBoundingClientRect();
      var rtlNow = document.documentElement.getAttribute("dir") === "rtl" || isRtl;
      var desiredLeft = rtlNow ? (r.right - pr.width) : r.left;
      var left = Math.max(10, Math.min(desiredLeft, viewW - pr.width - 10));
      var top = r.top - pr.height - 8;
      if (top < viewTop + 10) {
        top = Math.min(r.bottom + 8, viewBottom - pr.height - 10);
      }
      top = Math.max(viewTop + 8, Math.min(top, viewBottom - pr.height - 8));
      wsPopoverEl.style.left = Math.round(left) + "px";
      wsPopoverEl.style.top = Math.round(top) + "px";
    }

    viewportRepositionHandler = repositionPopover;
    window.addEventListener("resize", viewportRepositionHandler);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", viewportRepositionHandler);
      window.visualViewport.removeEventListener("scroll", viewportRepositionHandler);
    }
    repositionPopover();
  }

  // ---------------------------------------------------------------------------
  // 2. Native ARM64 Marketplace in the workbench and Codex MCP settings
  // ---------------------------------------------------------------------------
  var marketSectionEl = null;
  var marketLoading = false;
  var marketLoadFailed = false;
  var marketCatalogCache = null;
  var expandedCards = Object.create(null);
  var busyPlugins = Object.create(null);

  function resolveScrollableSettingsBox(el, root, excludeId) {
    var box = el.parentElement;
    while (box && box.parentElement && box.parentElement !== root && box.parentElement !== document.body) {
      var parent = box.parentElement;
      var pst = window.getComputedStyle(parent);
      if (pst.display === "flex" && (pst.flexDirection === "row" || pst.flexDirection === "row-reverse")) break;
      if (pst.overflowY === "auto" || pst.overflowY === "scroll") break;
      box = parent;
    }
    if (box) {
      var bst = window.getComputedStyle(box);
      if ((bst.overflowY === "auto" || bst.overflowY === "scroll") && box.firstElementChild && box.firstElementChild.id !== excludeId) {
        return box.firstElementChild;
      }
      return box;
    }
    return null;
  }

  function ensureMarketplaceSection() {
    if (!marketSectionEl) {
      marketSectionEl = document.createElement("section");
      marketSectionEl.id = "ce-arm64-market-section";
      marketSectionEl.setAttribute("aria-label", t("mktTitle"));
    }
    return marketSectionEl;
  }

  function syncNativeArm64Marketplace() {
    if (!IS_SUBPANEL) return;
    var root = document.getElementById("root");
    // The bundled settings UI only exposes this anchor on the MCP settings view
    // and on the MCP tab in Plugins settings. Its value is not localized.
    var host = root && root.querySelector('[data-settings-search-entry="mcp-server-manager"]');
    if (!host) {
      if (marketSectionEl && marketSectionEl.parentNode) marketSectionEl.remove();
      return;
    }
    var section = ensureMarketplaceSection();
    if (section.parentNode === host) return;
    host.appendChild(section);
    loadAndRenderArm64Marketplace();
  }

  function optionNode(parent, tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  const appearanceKey = "ce:appearance";
  const appearanceDefaults = {ui:"system",chat:"system",code:"monospace",size:14,codeSize:13,
    motion:"system",weight:"normal",contrast:"normal",pointer:"system",spell:"system",accent:"system"};
  const fonts = {system:"",sans:"sans-serif",serif:"serif",monospace:"monospace",rounded:"ui-rounded, sans-serif"};
  function appearance() {
    try { return {...appearanceDefaults,...JSON.parse(localStorage.getItem(appearanceKey))}; }
    catch { return {...appearanceDefaults}; }
  }
  function paintAppearance() {
    const a=appearance();
    let style=document.getElementById("ce-appearance-style");
    if (!style) {
      style=document.createElement("style");
      style.id="ce-appearance-style";
      document.head.append(style);
    }
    const ui=fonts[a.ui], chat=fonts[a.chat] || ui, code=fonts[a.code];
    const size=Number(a.size), codeSize=Number(a.codeSize);
    const accent={blue:"#3576df",green:"#128761",purple:"#9561cb",orange:"#ce611e"}[a.accent];
    const rules=[];
    if (ui) rules.push("html,body,#root,.ce-wb {--vscode-font-family:"+ui+"!important;--font-sans:"+ui+"!important;font-family:"+ui+"!important}");
    if (chat) rules.push("html,body,#root {--vscode-chat-font-family:"+chat+"!important} [data-message-author-role],.markdown,.ProseMirror {font-family:"+chat+"!important}");
    if (size!==14) rules.push("html {font-size:"+size+"px!important} html,body,#root {--vscode-font-size:"+size+"px!important;--vscode-chat-font-size:"+size+"px!important} .ce-wb-row,.ce-wb-action,.markdown,.ProseMirror {font-size:"+size+"px!important}");
    if (a.code!=="monospace" || codeSize!==13) rules.push("html,body,#root {--vscode-editor-font-size:"+codeSize+"px!important;--vscode-editor-font-family:"+code+"!important;--font-mono:"+code+"!important} pre,code,pre code {font-family:"+code+"!important;font-size:"+codeSize+"px!important}");
    if (a.weight==="medium") rules.push("body,#root,.ce-wb,.markdown {font-weight:500!important;--vscode-font-weight:500!important}");
    if (a.pointer==="on") rules.push("button:not(:disabled),a,[role=menuitem],[role=button]{cursor:pointer!important}");
    if (a.motion==="reduce") rules.push("*,*::before,*::after{transition-duration:0s!important;animation-duration:.01ms!important;animation-iteration-count:1!important;scroll-behavior:auto!important}");
    if (a.contrast==="high") rules.push("html,body,#root{--ce-fg-secondary:var(--ce-fg-primary)!important;--vscode-descriptionForeground:var(--ce-fg-primary)!important;--ce-border:currentColor!important}");
    if (accent) rules.push("html,body,#root {accent-color:"+accent+";--vscode-focusBorder:"+accent+"!important;--vscode-button-background:"+accent+"!important;--vscode-textLink-foreground:"+accent+"!important} .ce-wb-running{border-top-color:"+accent+"!important}");
    style.textContent=rules.join("\n");
    for (const field of document.querySelectorAll(".ProseMirror,textarea[data-pending-input-initialized]")) spellCheck(field,a.spell);
    window.dispatchEvent(new Event("ce:preferences"));
  }
  const originalSpell=new WeakMap();
  function spellCheck(field,value) {
    if (!originalSpell.has(field)) originalSpell.set(field,field.getAttribute("spellcheck"));
    const attr=value==="system"?originalSpell.get(field):String(value==="on");
    if (attr===null) field.removeAttribute("spellcheck");
    else field.setAttribute("spellcheck",attr);
  }
  document.addEventListener("focusin",e=>{
    if (e.target.matches(".ProseMirror,textarea[data-pending-input-initialized]"))
      spellCheck(e.target,appearance().spell);
  },true);
  function themeMode() {
    return ["system","dark","light"][window.top.Android?.getThemeMode?.()] || "system";
  }
  function setAppearance(key,value) {
    if (key==="theme" || key==="reset") {
      const bridge=window.top.Android;
      if (!bridge?.setThemeByUser(key==="reset"?"system":value)) {
        paintAppearance();
        showToast(isZh?"主题设置失败":"Theme unavailable");
        return;
      }
      window.top.__ceApplyThemeFromParent(bridge.getTheme());
    }
    if (key==="reset") localStorage.removeItem(appearanceKey);
    else if (key!=="theme") localStorage.setItem(appearanceKey,JSON.stringify({...appearance(),[key]:value}));
    paintAppearance();
    window.top.__cePaintAppearance?.();
  }
  window.__cePaintAppearance=paintAppearance;
  window.addEventListener("storage",e=>{if (e.key===appearanceKey) paintAppearance();});
  window.__ceAppearanceRows = function (input=false) {
    const groups=[],valuesNow=appearance();
    const tr=(zh,en)=>isZh?zh:en;
    const system=["system",tr("跟随系统","System")];
    const families=[["system",tr("默认","Default")],["sans",tr("无衬线","Sans serif")],
      ["serif",tr("衬线","Serif")],["monospace",tr("等宽","Monospace")],["rounded",tr("圆体","Rounded")]];
    const sizes=[11,12,13,14,15,16,17,18,20,22,24,26,28,32].map(i=>[i,i+" px"]);
    const heading=title=>groups.push({title,rows:[]});
    const row=(name,label,values)=>groups.at(-1).rows.push({
      name,label,values:values.map(([id,text])=>[String(id),text]),
      value:String(name==="theme"?themeMode():valuesNow[name])
    });
    const model={groups,change:setAppearance,reset:tr("恢复外观默认设置","Reset appearance"),
      preview:[tr("新聊天","New chat"),tr("今天想做点什么？","What would you like to work on?")]};
    if (input) {
      heading(tr("输入","Input"));
      row("spell",tr("输入拼写检查","Spell check"),[system,["on",tr("开启","On")],["off",tr("关闭","Off")]]);
      return model;
    }
    heading(tr("配色","Colors"));
    row("theme",tr("主题","Theme"),[system,["light",tr("浅色","Light")],["dark",tr("深色","Dark")]]);
    heading(tr("字体与字号","Typography"));
    row("ui",tr("界面字体","UI font"),families);
    row("chat",tr("正文字体","Text font"),families);
    row("size",tr("界面与正文字号","Text size"),sizes);
    row("code",tr("代码字体","Code font"),families.slice(1));
    row("codeSize",tr("代码字号","Code size"),sizes);
    row("weight",tr("字重","Weight"),[["normal",tr("常规","Normal")],["medium",tr("中等","Medium")]]);
    heading(tr("显示与动效","Display and motion"));
    row("accent",tr("强调色","Accent"),[families[0],["blue",tr("蓝色","Blue")],["green",tr("绿色","Green")],["orange",tr("橙色","Orange")],["purple",tr("紫色","Purple")]]);
    row("contrast",tr("对比度","Contrast"),[["normal",tr("标准","Normal")],["high",tr("高","High")]]);
    row("motion",tr("动态效果","Motion"),[system,["reduce",tr("减少动画","Reduce motion")]]);
    if (matchMedia("(any-pointer:fine)").matches) row("pointer",tr("鼠标指针","Pointer"),[system,["on",tr("手形","Hand")]]);
    return model;
  };

  let returnFromPage;
  window.__ceOpenAndroidPlugins = function () {
    if (IS_SUBPANEL) return;
    const zh = langCode === "zh";
    openDialog(zh ? "拓展功能" : "Extensions", function (container) {
      const box = optionNode(container,"div");
      box.className = "ce-options";
      const switches = new Map();
      function group(label) { return optionNode(box,"h3",label); }
      function row(key,title,hint) {
        const btn = optionNode(box,"button");
        btn.type = "button";
        btn.setAttribute("role","switch");
        btn.setAttribute("aria-checked","false");
        btn.disabled = true;
        const label = optionNode(btn,"span",title);
        if (hint) optionNode(label,"small",hint);
        optionNode(btn,"i");
        switches.set(key,btn);
        btn.onclick = () => {
          const on = btn.getAttribute("aria-checked") !== "true";
          switches.forEach(item => item.disabled = true);
          getBridge().workbenchOptionAuth(BRIDGE_TOKEN,key,on);
        };
      }
      group(zh ? "侧栏网页" : "Sidebar pages");
      const links = optionNode(box,"div");
      links.className = "ce-page-links";
      const redraw = () => {
        links.replaceChildren();
        const entries = workbench.pages();
        for (const [index, item] of entries.entries()) {
          const line = optionNode(links, "div");
          const edit = optionNode(line,"button",item.name);
          optionNode(edit,"small",new URL(item.url).host);
          edit.onclick = () => editPage(index);
          const remove = optionNode(line,"button",zh ? "移除" : "Remove");
          remove.onclick = () => {
            if (!confirm((zh ? "移除侧栏网页「" : "Remove “") + item.name + (zh ? "」？" : "”?"))) return;
            workbench.savePages(entries.filter((_,i) => i !== index));
            redraw();
          };
        }
        optionNode(links,"button",zh ? "＋ 添加侧栏网页" : "＋ Add sidebar page").onclick = () => editPage();
      };
      function editPage(index) {
        const entries = workbench.pages();
        const item = entries[index];
        const prev=container.scrollTop, focus=document.activeElement;
        box.hidden=true;
        const dialog = optionNode(container,"div");
        dialog.className = "ce-options ce-edit-page";
        returnFromPage=()=>{
          returnFromPage=null;
          dialog.remove();
          box.hidden=false;
          dlgTitleEl.textContent=zh?"拓展功能":"Extensions";
          container.scrollTop=prev;
          focus?.focus({preventScroll:true});
        };
        const title = item ? (zh ? "编辑侧栏网页" : "Edit page") : (zh ? "添加侧栏网页" : "Add page");
        dialog.setAttribute("aria-label",title);
        dlgTitleEl.textContent=title;
        const form = optionNode(dialog,"form");
        const name = optionNode(optionNode(form,"label",zh ? "名称（最多 10 个字）" : "Name (up to 10 characters)"),"input");
        name.value = item?.name || "";
        name.required = true;
        const url = optionNode(optionNode(form,"label",zh ? "网址" : "URL"),"input");
        url.type = "url";
        url.value = item?.url || "";
        url.placeholder = "http://localhost:3000";
        url.required = true;
        const error = optionNode(form,"small");
        error.setAttribute("role","alert");
        const actions = optionNode(form,"footer");
        const cancel = optionNode(actions,"button",zh ? "取消" : "Cancel");
        cancel.type = "button";
        cancel.onclick = returnFromPage;
        optionNode(actions,"button",zh ? "保存" : "Save").type = "submit";
        form.onsubmit = e => {
          e.preventDefault();
          const page = {name:name.value.trim(), url:url.value.trim()};
          if (!page.name || [...page.name].length > 10) {
            error.textContent = zh ? "请输入 1 到 10 个字" : "Enter 1–10 characters";
            name.focus();
            return;
          }
          if (!workbench.validPage(page)) {
            error.textContent = zh ? "请填写不含账号密码的 HTTP 或 HTTPS 网址" : "Enter an HTTP or HTTPS URL without credentials";
            url.focus();
            return;
          }
          entries[item ? index : entries.length] = {...page,url:new URL(page.url).href};
          if (!workbench.savePages(entries)) {
            error.textContent = zh ? "无法保存，请检查可用空间" : "Check available storage";
            return;
          }
          redraw();
          returnFromPage();
        };
        name.focus();
      }
      redraw();
      group(zh ? "显示" : "Display");
      row("gpu",zh ? "GPU 图层加速" : "GPU layers",zh ? "用于网页和终端，可能增加显存占用" : "Web and terminal");
      group(zh ? "后台保护" : "Background");
      row("wake",zh ? "自动获取唤醒锁" : "Automatic CPU wake lock",zh ? "核心运行期间保持 CPU 唤醒，增加耗电" : "While the core is running");
      row("wakeSsh",zh?"仅 SSH 使用期间":"Only during SSH activity",zh?"连接、远程命令或文件传输结束后释放":"Release when remote work ends");
      const wakeAction=optionNode(box,"button");
      wakeAction.type="button";
      const wakeText=optionNode(wakeAction,"span");
      const wakeState=optionNode(wakeAction,"small");
      row("audio",zh ? "后台静默音频" : "Silent playback",zh ? "循环播放静音，不使用麦克风" : "");
      row("overlay",zh ? "微型悬浮窗" : "Tiny overlay",zh ? "在屏幕角落显示一个像素" : "");
      row("location",zh ? "后台粗略定位" : "Approximate location",zh ? "需允许始终访问位置，不保存坐标" : "");
      group(zh ? "系统授权" : "System access");
      row("notify",zh ? "运行通知" : "Notifications");
      row("battery",zh ? "不受电池优化限制" : "Battery exemption");
      const details=optionNode(box,"details");
      optionNode(details,"summary",zh?"运行与退出记录":"Runtime and exit history");
      const diagnostics = optionNode(details,"small");
      diagnostics.style.cssText="display:block;white-space:pre-line;padding:10px 0;line-height:1.6";
      const rootHeader = group("ROOT");
      rootHeader.hidden = true;
      row("rootWake",zh?"自动获取唤醒锁":"Automatic CPU wake lock",zh?"与后台保护共用设置，无需 ROOT 权限":"Same as Background, no root needed");
      switches.get("rootWake").onclick=()=>switches.get("wake").click();
      const rootRows = {
        rootTerminal: [zh ? "真机终端默认使用 ROOT" : "Use ROOT by default",
          zh ? "真机终端与聊天命令共用权限，切换前请先结束旧任务" : "Finish local tasks before switching"],
        rootTasks: [zh ? "任务期间保护" : "Protect active tasks",
          zh ? "聊天、自动化或 SSH 活跃时申请唤醒和短期休眠豁免，可能增加耗电" : "Keep CPU awake and request temporary Doze exemptions during tasks"],
        rootIdle: [zh ? "休眠白名单" : "Doze exemption", zh ? "允许 Codex 在休眠期间使用网络" : "Allow network access during Doze"],
        rootBackground: [zh ? "允许后台运行" : "Allow background activity", zh ? "放宽 Codex 的后台运行限制" : "Reduce background restrictions for Codex"],
        rootServices: [zh ? "允许后台服务" : "Allow background services", zh ? "放宽 Codex 的后台服务限制" : "Reduce service restrictions for Codex"]
      };
      for (const [key, [label, hint]] of Object.entries(rootRows)) {
        row(key,label,hint);
        switches.get(key).style.display = "none";
      }
      rootHeader.style.display = "none";
      window.__ceOptions = data => {
        const lines=[data.coreReady ? (zh?"核心运行中":"Core ready") : (zh?"核心未就绪":"Core not ready")];
        const state=data.taskDenied ? (zh?"授权失败，请重新验证":"Authorization failed") :
          !data.rootTasks ? "" : !data.taskActive ? (zh?"已开启，等待任务":"Enabled, waiting for a task") :
          !data.taskWake ? (zh?"任务运行中，未获得唤醒锁":"Task running without wake lock") :
          data.taskExempt ? (zh?"保护中":"Protected") : (zh?"CPU 已唤醒，系统豁免未确认":"CPU awake, exemption unconfirmed");
        if (data.coreExitAt) lines.push((zh?"核心上次异常退出码 ":"Last core exit code ")+data.coreExitCode+" · "+new Date(data.coreExitAt).toLocaleString());
        if (data.appExitAt) {
          const reasons=zh?["未知","自行退出","信号","低内存","崩溃","原生崩溃","无响应","初始化失败","权限变更","资源用量过高","用户请求","用户停止","依赖退出","其他","冻结","应用状态变更","更新"]:
            ["Unknown","Self exit","Signal","Low memory","Crash","Native crash","ANR","Initialization","Permission change","Resource use","User request","User stop","Dependency","Other","Freezer","State change","Update"];
          lines.push((zh?"应用上次退出 · ":"Last app exit · ")+(reasons[data.appExitReason]??data.appExitReason)+" · "+new Date(data.appExitAt).toLocaleString());
        }
        if(data.wakeStatus)lines.push(data.wakeStatus+" · "+(zh?"累计 ":"Total ")+data.wakeMinutes+(zh?" 分钟":" min"));
        if(data.wakeLast)lines.push(data.wakeLast);
        diagnostics.textContent=lines.join("\n");
        data.rootWake=data.wake;
        switches.get("rootWake").style.display=data.rootAvailable?"":"none";
        wakeState.textContent=(data.wakeStatus||"")+(data.notify?"":zh?" · 系统通知不可见":" · Notifications off");
        wakeText.textContent=data.wakeLabel||"";
        wakeAction.onclick=()=>getBridge().workbenchOptionAuth(BRIDGE_TOKEN,"wake."+data.wakeAction,true);
        rootHeader.hidden = !data.rootAvailable;
        rootHeader.style.display = data.rootAvailable ? "" : "none";
        switches.forEach((btn,key) => {
          btn.disabled = !!data.busy;
          btn.setAttribute("aria-checked",String(!!data[key]));
          if(key==="wakeSsh")btn.disabled=!!data.busy||!data.wake;
          if (!rootRows[key]) return;
          btn.style.display = data.rootAvailable ? "" : "none";
          const hint = btn.querySelector("small");
          if (data[key + "Unsupported"]) {
            btn.disabled = true;
            hint.textContent = zh ? "系统未提供此权限状态" : "Permission state unavailable";
          } else if (data[key + "Changed"]) {
            hint.textContent = zh ? "系统权限已变更，点按重新授权" : "Permission changed. Tap to reapply.";
          } else if (!data[key] && data[key + "Allowed"]) {
            btn.style.display = "none";
          } else hint.textContent = key==="rootTasks" && state ? state : rootRows[key][1];
        });
      };
      getBridge()?.workbenchOptionAuth?.(BRIDGE_TOKEN,"",false);
      function section(title,load) {
        const wrap = optionNode(box,"details");
        optionNode(wrap,"summary",title);
        wrap.ontoggle = () => {
          if (!wrap.open) return;
          wrap.ontoggle = null;
          load(optionNode(wrap,"div"));
        };
      }
      section(t("mktTitle"),host => {
        host.appendChild(ensureMarketplaceSection());
        loadAndRenderArm64Marketplace();
      });
    }, function () { returnFromPage=null; delete window.__ceOptions; }, 620);
  };

  var availablePlugins=new Map();
  function newerPlugin(a,b) {
    return a&&b&&a.localeCompare(b,"en",{numeric:true})>0;
  }
  function loadAndRenderArm64Marketplace() {
    if (marketLoading) return;
    marketLoading = true;
    marketLoadFailed = false;
    if (!marketCatalogCache) renderArm64Cards();
    apiGet("/api/plugins").then(function (data) {
      if (!data || !Array.isArray(data.plugins)) throw new Error("Invalid plugin catalog");
      marketCatalogCache = data.plugins.map(function(item){
        var latest=availablePlugins.get(item.id);
        return latest&&!item.localOnly?Object.assign({},item,latest):item;
      }).filter(function(item){return item.installed||!item.localOnly;});
    }).catch(function () {
      marketLoadFailed = true;
    }).then(function () {
      marketLoading = false;
      renderArm64Cards();
    });
  }

  function pickPluginShortText(pl) {
    if (isZh && pl.shortZh) return pl.shortZh;
    if (isAr && pl.shortAr) return pl.shortAr;
    if (isEs && pl.shortEs) return pl.shortEs;
    return pl.shortEn || pl.description || pl.shortEs || "";
  }

  function pickPluginFullDesc(pl) {
    if (isZh && pl.descriptionZh) return pl.descriptionZh;
    if (isAr && pl.descriptionAr) return pl.descriptionAr;
    if (isEs && pl.descriptionEs) return pl.descriptionEs;
    return pl.description || pl.shortEn || pl.descriptionEs || "";
  }

  function renderArm64Cards() {
    if (!marketSectionEl) return;
    var list = marketCatalogCache || [];
    marketSectionEl.innerHTML = "";

    var hdr = document.createElement("div");
    hdr.className = "ce-mkt-hdr";
    hdr.innerHTML =
      '<div class="ce-mkt-title-wrap">' +
      '<span class="ce-mkt-title">' + escapeHtml(t("mktTitle")) + "</span>" +
      '<span class="ce-mkt-count">' + list.length + "</span>" +
      "</div>";
    var check=document.createElement("button");
    check.type="button";
    check.className="ce-btn";
    check.textContent=isZh?"检查插件更新":"Check updates";
    check.onclick=function(){
      check.disabled=true;
      check.textContent=t("mktLoading");
      if(!getHostRpc()?.checkPluginUpdates?.(function(result){
        check.disabled=false;
        if(!result?.ok){showToast(t("mktLoadError"));renderArm64Cards();return;}
        availablePlugins=new Map(result.plugins.map(p=>[p.id,p]));
        var n=list.filter(p=>p.installed&&newerPlugin(availablePlugins.get(p.id)?.version,p.installedVersion)).length;
        showToast(isZh?(n?n+" 个插件可更新":"所有已安装插件均为最新可用版本"):(n?n+" updates available":"Up to date"));
        loadAndRenderArm64Marketplace();
      })){showToast(t("bridgeUnavailable"));renderArm64Cards();}
    };
    hdr.appendChild(check);
    marketSectionEl.appendChild(hdr);

    var sub = document.createElement("div");
    sub.className = "ce-mkt-sub";
    sub.textContent = t("mktSub");
    marketSectionEl.appendChild(sub);

    if (marketLoadFailed || !list.length) {
      var status = document.createElement("p");
      status.className = "ce-mkt-sub";
      status.setAttribute("role", "status");
      status.textContent = t(marketLoading ? "mktLoading" : marketLoadFailed ? "mktLoadError" : "mktEmpty");
      marketSectionEl.appendChild(status);
      if (marketLoadFailed) {
        var retry = document.createElement("button");
        retry.type = "button";
        retry.className = "ce-btn";
        retry.textContent = t("mktRetry");
        retry.onclick = loadAndRenderArm64Marketplace;
        marketSectionEl.appendChild(retry);
      }
    }

    var grid = document.createElement("div");
    grid.className = "ce-mkt-grid";

    list.forEach(function (pl) {
      var id = pl.id || pl.name;
      var isBusy = Boolean(busyPlugins[id]);
      var isOn = Boolean(pl.enabled);
      var update=pl.installed&&!pl.localOnly&&pl.archiveUrl&&(!pl.installedVersion||newerPlugin(pl.version,pl.installedVersion));
      var isExp = Boolean(expandedCards[id]);

      var card = document.createElement("div");
      card.className = "ce-mkt-card" + (isExp ? " expanded" : "");

      var row = document.createElement("div");
      row.className = "ce-mkt-row";

      var ico = document.createElement("div");
      ico.className = "ce-mkt-ico";
      ico.innerHTML = SVG.pluginIcon(pl.icon || "cube");

      var body = document.createElement("div");
      body.className = "ce-mkt-body";
      var shortText = isBusy ? t("mktBusy") : (update?(isZh?"可更新 · ":"Update · "):"")+pickPluginShortText(pl);

      body.innerHTML =
        '<div class="ce-mkt-name-row"><span class="ce-mkt-name">' + escapeHtml(pl.title || id) + "</span></div>" +
        '<div class="ce-mkt-desc">' + escapeHtml(shortText) + "</div>";

      var right = document.createElement("div");
      right.className = "ce-mkt-right";

      if (isBusy) {
        var sp = document.createElement("span");
        sp.className = "ce-spinner";
        right.appendChild(sp);
      } else {
        var sw = document.createElement("button");
        sw.type = "button";
        sw.role = "switch";
        sw.setAttribute("aria-checked", isOn ? "true" : "false");
        sw.setAttribute("aria-label", (pl.title || id));
        sw.className = "ce-switch" + (isOn ? " on" : "");
        sw.innerHTML = '<span class="ce-switch-thumb"></span>';
        sw.onclick = function (ev) {
          ev.stopPropagation();
          onToggleArm64Plugin(pl, !isOn);
        };
        right.appendChild(sw);
      }

      var chev = document.createElement("span");
      chev.className = "ce-mkt-chev";
      chev.innerHTML = SVG.chevRight14;
      right.appendChild(chev);

      row.onclick = function () {
        expandedCards[id] = !expandedCards[id];
        card.classList.toggle("expanded", expandedCards[id]);
      };

      row.appendChild(ico);
      row.appendChild(body);
      row.appendChild(right);
      card.appendChild(row);

      var detail = document.createElement("div");
      detail.className = "ce-mkt-detail";
      var fullDesc = pickPluginFullDesc(pl) || shortText;
      var dText = document.createElement("div");
      dText.textContent = fullDesc;
      detail.appendChild(dText);

      var meta = document.createElement("div");
      meta.className = "ce-mkt-meta";
      meta.innerHTML =
        '<span dir="ltr">v' + escapeHtml(pl.installedVersion || pl.version || "—") + (pl.localOnly?(isZh?" · 仅本机":" · Local only"):" · ARM64") +
        (pl.installed ? escapeHtml(t("installedBadge")) : "") + "</span>";

      if (pl.installed && !isBusy) {
        if(update){
          var change=document.createElement("p");
          change.textContent=(pl.services?.length?pl.services.join(" · ")+" → ":"")+
            "v"+pl.version;
          detail.appendChild(change);
          var apply=document.createElement("button");
          apply.className="ce-btn";
          apply.textContent=isZh?"更新":"Update";
          apply.onclick=()=>onToggleArm64Plugin(pl,true,true);
          meta.appendChild(apply);
        }
        var unBtn = document.createElement("button");
        unBtn.type = "button";
        unBtn.className = "ce-btn";
        unBtn.style.minHeight = "34px";
        unBtn.style.padding = "0 12px";
        unBtn.style.fontSize = "12px";
        unBtn.textContent = t("uninstall");
        unBtn.onclick = function (ev) {
          ev.stopPropagation();
          onUninstallArm64Plugin(pl);
        };
        meta.appendChild(unBtn);
      }
      detail.appendChild(meta);
      card.appendChild(detail);
      grid.appendChild(card);
    });

    marketSectionEl.appendChild(grid);
  }

  function onToggleArm64Plugin(pl, nextEnable, reinstall) {
    var id = pl.id || pl.name;
    var nameKey = pl.name || pl.id;
    var rpc = getHostRpc();

    busyPlugins[id] = true;
    renderArm64Cards();

    function finishRefresh(toastMsg) {
      delete busyPlugins[id];
      if (toastMsg) showToast(toastMsg);
      loadAndRenderArm64Marketplace();
    }

    if (nextEnable && (!pl.installed||reinstall) && pl.archiveUrl) {
      if (!rpc) {
        finishRefresh(t("bridgeUnavailable"));
        return;
      }
      var started = rpc.installPlugin(nameKey, pl.archiveUrl, pl.version || "1.0.0", pl.sha256 || "", function (res) {
        if (res && res.ok) {
          finishRefresh(res.reloaded===false?(isZh?"已安装，请重启核心使更改生效":"Restart the core to apply changes"):
            (pl.title || nameKey) + (reinstall?" · "+pl.version:t("enabledSuffix")));
        } else {
          finishRefresh((res && res.error) || t("installErr"));
        }
      });
      if (!started) {
        finishRefresh(t("bridgeUnavailable"));
      }
      return;
    }

    if (pl.installed && rpc) {
      var toggled = rpc.togglePlugin(nameKey, nextEnable, function (res) {
        if (res && res.ok) {
          finishRefresh((pl.title || nameKey) + (nextEnable ? t("enabledSuffix") : t("disabledSuffix")));
        } else {
          finishRefresh((res && res.error) || t("pluginUpdateErr"));
        }
      });
      if (toggled) return;
    }

    finishRefresh(t("bridgeUnavailable"));
  }

  function onUninstallArm64Plugin(pl) {
    var id = pl.id || pl.name;
    var nameKey = pl.name || pl.id;
    var rpc = getHostRpc();
    if (!rpc) {
      showToast(t("bridgeUnavailable"));
      return;
    }
    busyPlugins[id] = true;
    renderArm64Cards();
    var ok = rpc.uninstallPlugin(nameKey, function () {
      delete busyPlugins[id];
      showToast((pl.title || nameKey) + t("uninstalledSuffix"));
      loadAndRenderArm64Marketplace();
    });
    if (!ok) {
      delete busyPlugins[id];
      renderArm64Cards();
      showToast(t("uninstallErr"));
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Modals, Subpanel Sheet & Native File/Folder Dialogs
  // ---------------------------------------------------------------------------
  var backdropEl = null;
  var dlgBoxEl = null;
  var dlgTitleEl = null;
  var dlgHdrRightEl = null;
  var dlgBodyEl = null;
  var onCloseCleanup = null;

  function ensureDialogDom() {
    if (backdropEl) return;
    backdropEl = document.createElement("div");
    backdropEl.id = "ce-dialog-backdrop";
    backdropEl.onclick = function (ev) { if (ev.target === backdropEl) closeDialog(); };
    dlgBoxEl = document.createElement("div");
    dlgBoxEl.id = "ce-dialog-box";
    var hdr = document.createElement("div");
    hdr.className = "ce-dlg-hdr";
    dlgTitleEl = document.createElement("div");
    dlgTitleEl.style.cssText = "font-weight:500;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
    var rightWrap = document.createElement("div");
    rightWrap.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
    dlgHdrRightEl = document.createElement("div");
    dlgHdrRightEl.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
    var cls = document.createElement("button");
    cls.type = "button";
    cls.className = "ce-dlg-close";
    cls.setAttribute("aria-label", t("close"));
    cls.innerHTML = SVG.close16;
    cls.onclick = function () { if (returnFromPage) returnFromPage(); else closeDialog(); };
    rightWrap.appendChild(dlgHdrRightEl);
    rightWrap.appendChild(cls);
    hdr.appendChild(dlgTitleEl);
    hdr.appendChild(rightWrap);
    dlgBodyEl = document.createElement("div");
    dlgBodyEl.className = "ce-dlg-body";
    dlgBoxEl.appendChild(hdr);
    dlgBoxEl.appendChild(dlgBodyEl);
    backdropEl.appendChild(dlgBoxEl);
    document.body.appendChild(backdropEl);
  }

  function openDialog(title, renderFn, cleanupFn, maxWidthPx) {
    ensureDialogDom();
    var wasOpen = backdropEl.classList.contains("open");
    if (onCloseCleanup) {
      try { onCloseCleanup(); } catch (_) {}
      onCloseCleanup = null;
    }
    dlgBoxEl.style.maxWidth = (maxWidthPx || 520) + "px";
    dlgTitleEl.textContent = title;
    dlgHdrRightEl.innerHTML = "";
    dlgBodyEl.innerHTML = "";
    onCloseCleanup = cleanupFn || null;
    renderFn(dlgBodyEl, dlgHdrRightEl);
    backdropEl.classList.add("open");
    if (!wasOpen) pushOverlayHistory("dialog");
  }

  function closeDialog(skipHistoryBack) {
    if (!backdropEl || !backdropEl.classList.contains("open")) return;
    backdropEl.classList.remove("open");
    if (onCloseCleanup) {
      var fn = onCloseCleanup;
      onCloseCleanup = null;
      try { fn(); } catch (_) {}
    }
    if (skipHistoryBack !== true) popOverlayHistory();
  }

  function openFolderBrowserModal(title, onResult, rpc) {
    var settled = false;
    function complete(dir) {
      if (settled) return;
      settled = true;
      if (typeof onResult === "function") onResult(dir || "");
    }

    openDialog(title, function (container) {
      var browsePath = currentWorkspace;

      if (rpc && typeof rpc.hasDirectoryPicker === "function" && rpc.hasDirectoryPicker()) {
        var topRow = document.createElement("div");
        topRow.style.cssText = "display:flex;gap:8px;margin-bottom:10px;";
        var safBtn = document.createElement("button");
        safBtn.type = "button";
        safBtn.className = "ce-btn primary";
        safBtn.textContent = t("androidPicker");
        safBtn.onclick = function () {
          var launched = rpc.pickDirectory(function (picked) {
            if (picked) {
              complete(picked);
              closeDialog();
            }
          });
          if (!launched) {
            showToast(t("pickerUnavailable"));
          }
        };
        topRow.appendChild(safBtn);
        container.appendChild(topRow);
      }

      var quickRow = document.createElement("div");
      quickRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;";
      [
        { label: "Documents", path: "/storage/emulated/0/Documents" },
        { label: "Codex", path: "/storage/emulated/0/Documents/Codex" },
        { label: "IA", path: "/storage/emulated/0/IA" },
        { label: "Download", path: "/storage/emulated/0/Download" }
      ].forEach(function (q) {
        var p = document.createElement("button");
        p.type = "button";
        p.className = "ce-btn";
        p.dir = "ltr";
        p.textContent = q.label;
        p.onclick = function () { loadDir(q.path); };
        quickRow.appendChild(p);
      });
      container.appendChild(quickRow);

      var pathBar = document.createElement("div");
      pathBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid rgba(128,128,128,0.2);border-radius:10px;margin-bottom:8px;";
      var pathLbl = document.createElement("div");
      pathLbl.dir = "ltr";
      pathLbl.style.cssText = "font-family:var(--vscode-editor-font-family);font-size:11.5px;word-break:break-all;flex:1;text-align:left;";
      var openHere = document.createElement("button");
      openHere.type = "button";
      openHere.className = "ce-btn primary";
      openHere.textContent = t("useFolder");
      openHere.onclick = function () {
        complete(browsePath);
        closeDialog();
      };
      pathBar.appendChild(pathLbl);
      pathBar.appendChild(openHere);
      container.appendChild(pathBar);

      var dirList = document.createElement("div");
      container.appendChild(dirList);

      function loadDir(target) {
        browsePath = target;
        pathLbl.textContent = target;
        dirList.innerHTML = "";
        apiGet("/api/fs/dir?path=" + encodeURIComponent(target)).then(function (data) {
          browsePath = (data && data.directory) || target;
          pathLbl.textContent = browsePath;
          dirList.innerHTML = "";
          if (browsePath !== "/" && data && data.parent && data.parent !== browsePath) {
            var up = document.createElement("div");
            up.className = "ce-ws-row";
            up.innerHTML = SVG.up15 + "<span>..</span>";
            up.onclick = function () { loadDir(data.parent); };
            dirList.appendChild(up);
          }
          ((data && data.items) || []).forEach(function (d) {
            var row = document.createElement("div");
            row.className = "ce-ws-row";
            row.innerHTML = SVG.folder14 + '<span dir="ltr" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:start">' + escapeHtml(d.name) + "</span>";
            row.onclick = function () { loadDir(d.path); };
            dirList.appendChild(row);
          });
        }).catch(function () {});
      }
      loadDir(browsePath);
    }, function () {
      complete("");
    }, 480);
  }

  var subSheetEl = null;
  var subFrameEl = null;
  var subTitleEl = null;
  var activeSubPanelId = null;
  var settingsFrameTimer = null;
  var settingsPanel = false;
  let settingsPage=null;
  let loadingPrefs;
  window.__ceSettingsReady=()=>{
    clearTimeout(loadingPrefs);
    document.getElementById("ce-settings-load")?.remove();
  };

  function openSubPanelSheet(panelId, title) {
    if (!subSheetEl) {
      subSheetEl = document.createElement("div");
      subSheetEl.id = "ce-subpanel-sheet";
      var hdr = document.createElement("div");
      hdr.className = "ce-sub-hdr";
      var backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "ce-sub-back";
      backBtn.innerHTML = SVG.back16 + "<span>" + escapeHtml(t("back")) + "</span>";
      backBtn.onclick = function () { closeSubPanelSheet(); };
      subTitleEl = document.createElement("span");
      var spacer = document.createElement("span");
      spacer.style.width = "64px";
      hdr.appendChild(backBtn);
      hdr.appendChild(subTitleEl);
      hdr.appendChild(spacer);
      subFrameEl = document.createElement("iframe");
      subFrameEl.id = "ce-subpanel-frame";
      subSheetEl.appendChild(hdr);
      subSheetEl.appendChild(subFrameEl);
      document.body.appendChild(subSheetEl);
    }
    clearTimeout(settingsFrameTimer);
    const samePanel = activeSubPanelId === panelId;
    if (settingsPage) {
      if (samePanel) return;
      settingsPage.close();
    }
    if (activeSubPanelId && !samePanel) {
      apiPost("/api/subpanel/close", {panelId:activeSubPanelId}).catch(() => {});
    }
    activeSubPanelId = panelId;
    settingsPanel = /Codex Settings|设置|Settings|الإعدادات|Configuración/i.test(title || "");
    subTitleEl.textContent = settingsPanel && isZh ? "设置" : title || "Codex";
    window.__ceSettingsReady();
    if (settingsPanel && !samePanel) {
      const load=document.createElement("button");
      load.id="ce-settings-load";
      load.textContent=isZh?"正在加载设置…":"Loading settings…";
      load.style.cssText="background:transparent;color:inherit;padding:10px;border:none";
      subFrameEl.before(load);
      loadingPrefs=setTimeout(()=>{
        load.textContent=isZh?"设置未加载，点此重试":"Retry loading settings";
        load.onclick=()=>{subFrameEl.src=subFrameEl.src;load.textContent=isZh?"重新加载":"Reload";};
      },9000);
    }
    if (!samePanel) subFrameEl.src =
      "/?panel=" + encodeURIComponent(panelId) +
      "&subpanel=1&theme=" + encodeURIComponent(currentTheme) +
      "&lang=" + encodeURIComponent(currentLocale);
    if (!subSheetEl.classList.contains("open")) {
      subSheetEl.classList.add("open");
      pushOverlayHistory("subpanel");
    }
  }

  function closeSubPanelSheet(skipHistoryBack, returnToChat = false) {
    if (!subSheetEl || !subSheetEl.classList.contains("open")) return;
    if (!returnToChat && (settingsPage ? settingsPage.back() : settingsPanel && subFrameEl.contentWindow?.__ceSettingsBack?.())) {
      if (skipHistoryBack===true) pushOverlayHistory("subpanel");
      return;
    }
    window.__ceSettingsReady();
    subSheetEl.classList.remove("open");
    if (settingsPanel && activeSubPanelId) {
      settingsFrameTimer = setTimeout(releaseSubPanel, 120000);
    } else releaseSubPanel();
    if (skipHistoryBack !== true) popOverlayHistory();
  }

  function releaseSubPanel() {
    settingsPage?.close();
    clearTimeout(settingsFrameTimer);
    const id = activeSubPanelId;
    activeSubPanelId = null;
    settingsPanel = false;
    subFrameEl.src = "about:blank";
    if (id) apiPost("/api/subpanel/close", {panelId:id}).catch(() => {});
  }

  function openFileEditorDialog(filePath, initialContent, title) {
    if (/\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(filePath)) {
      openDialog(title || basename(filePath), function (container) {
        var img = document.createElement("img");
        img.src = "/api/fs/raw?path=" + encodeURIComponent(filePath) + "&t=" + Date.now();
        img.style.cssText = "max-width:100%;max-height:64dvh;display:block;margin:0 auto;border-radius:8px;";
        container.appendChild(img);
      });
      return;
    }
    openDialog(title || basename(filePath), function (container, hdrRight) {
      var hint = document.createElement("div");
      hint.dir = "ltr";
      hint.style.cssText = "font-family:var(--vscode-editor-font-family);font-size:11px;opacity:0.65;margin-bottom:8px;word-break:break-all;text-align:left;";
      hint.textContent = filePath;
      container.appendChild(hint);

      var ta = document.createElement("textarea");
      ta.className = "ce-editor-area";
      ta.spellcheck = false;
      ta.value = initialContent != null ? initialContent : "";
      container.appendChild(ta);

      const copyBtn=document.createElement("button");
      copyBtn.className="ce-btn";
      copyBtn.type="button";
      copyBtn.textContent=t("copy");
      copyBtn.onclick=async()=>{
        try {await navigator.clipboard.writeText(ta.value);showToast(t("copied"));}
        catch {showToast(t("copyError"));}
      };
      hdrRight.append(copyBtn);
      var saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "ce-btn primary";
      saveBtn.textContent = t("save");
      saveBtn.onclick = function () {
        saveBtn.disabled = true;
        apiPost("/api/fs/write", { path: filePath, content: ta.value }).then(function (r) {
          saveBtn.disabled = false;
          showToast(r && r.ok
            ? (t("savedPrefix") + basename(filePath))
            : t("saveErr"));
        }).catch(function () {
          saveBtn.disabled = false;
          showToast(t("saveErr"));
        });
      };
      hdrRight.appendChild(saveBtn);

      if (initialContent == null) {
        saveBtn.disabled=copyBtn.disabled=ta.readOnly=true;
        ta.placeholder = "…";
        apiGet("/api/fs/read?path=" + encodeURIComponent(filePath)).then(function (r) {
          ta.placeholder = "";
          ta.value = (r && r.content) || "";
          saveBtn.disabled=copyBtn.disabled=ta.readOnly=false;
        }).catch(function () {
          ta.placeholder = "";
        });
      }
    });
  }

  var MAX_ATTACHMENT_BYTES = 11 * 1024 * 1024;

  function handleShowOpenDialog(pkt) {
    var reqId = pkt.reqId;
    var resolved = false;
    function finish(paths) {
      if (resolved) return;
      resolved = true;
      apiPost("/api/dialog/resolve", { reqId: reqId, paths: paths || [] }).catch(function () {});
    }

    if (pkt.canSelectFolders && !pkt.canSelectFiles) {
      openFolderBrowserModal(pkt.title || t("attachFolder"), function (pickedDir) {
        if (pickedDir) {
          finish([normalizeWsPath(pickedDir)]);
        } else {
          finish([]);
        }
      }, getHostRpc());
      return;
    }

    var inp = document.createElement("input");
    inp.type = "file";
    inp.style.display = "none";
    if (pkt.canSelectMany) inp.multiple = true;
    if (pkt.filters && pkt.filters.Images) inp.accept = "image/*";
    document.body.appendChild(inp);

    var cleaned = false;
    function cleanupInput() {
      if (cleaned) return;
      cleaned = true;
      if (inp.parentNode) inp.parentNode.removeChild(inp);
    }

    inp.onchange = function () {
      var files = Array.prototype.slice.call(inp.files || []);
      cleanupInput();
      if (files.length === 0) {
        finish([]);
        return;
      }
      var validFiles = files.filter(function (f) {
        if (f.size > MAX_ATTACHMENT_BYTES) {
          showToast(t("fileTooLargePrefix") + f.name);
          return false;
        }
        return true;
      });
      if (validFiles.length === 0) {
        finish([]);
        return;
      }
      Promise.all(validFiles.map(function (f) {
        return new Promise(function (resolve) {
          var reader = new FileReader();
          reader.onload = function () {
            var resStr = String(reader.result || "");
            var comma = resStr.indexOf(",");
            var b64 = comma >= 0 ? resStr.slice(comma + 1) : resStr;
            apiPost("/api/fs/upload-attachment", { name: f.name, dataBase64: b64 })
              .then(function (r) { resolve((r && r.ok && r.path) ? r.path : ""); })
              .catch(function () { resolve(""); });
          };
          reader.onerror = function () { resolve(""); };
          reader.readAsDataURL(f);
        });
      })).then(function (uploadedPaths) {
        finish(uploadedPaths.filter(Boolean));
      });
    };
    inp.addEventListener("cancel", function () {
      cleanupInput();
      finish([]);
    });
    inp.click();
  }

  // ---------------------------------------------------------------------------
  // 2b. Native GitHub Releases OTA Updater Card (Codex Settings -> General)
  // ---------------------------------------------------------------------------
  var otaSectionEl = null;
  var otaBannerEl = null;
  var otaDismissedVer = "";
  var currentOtaState = { type: "idle" };

  var GENERAL_HEADING_SET = {
    "General": 1,
    "عام": 1,
    "العامة": 1,
    "الإعدادات العامة": 1,
    "Général": 1,
    "Allgemein": 1,
    "Geral": 1,
    "Generale": 1,
    "Общие": 1,
    "一般": 1,
    "常规": 1,
    "일반": 1
  };

  function readInitialOtaState() {
    var rpc = getHostRpc();
    if (rpc && typeof rpc.getUpdateState === "function") {
      var st = rpc.getUpdateState();
      if (st && typeof st === "object") currentOtaState = st;
    }
  }

  function findGeneralSettingsHost() {
    if (!IS_SUBPANEL) return null;
    var root = document.getElementById("root");
    if (!root) return null;

    var locPath = (window.location.pathname || "") + (window.location.hash || "");
    var isGeneralRoute = /settings\/(general|general-settings)(?:$|[/?#])/i.test(locPath);

    var candidates = root.querySelectorAll("h1, h2, h3, [role='heading'], div, span");
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.children.length > 0) continue;
      var txt = (el.textContent || "").trim();
      if (!GENERAL_HEADING_SET[txt] && !isGeneralRoute) continue;
      if (el.closest("button, a, nav, aside, [role='tablist'], article, [data-message-author-role], #ce-ota-update-section")) {
        continue;
      }
      var fst = window.getComputedStyle(el);
      if (parseFloat(fst.fontSize || "0") < 17) continue;

      var resolved = resolveScrollableSettingsBox(el, root, "ce-ota-update-section");
      if (resolved) return resolved;
    }
    return null;
  }

  function renderOtaSettingsCard() {
    if (!otaSectionEl) return;
    var st = currentOtaState || { type: "idle" };
    var stateKind = st.type || "idle";
    var instVer = st.installedVersion || "26.51123.1-r1";
    var remVer = st.version || "";
    var prog = typeof st.progress === "number" ? st.progress : -1;
    var rpc = getHostRpc();

    otaSectionEl.innerHTML = "";
    var card = document.createElement("div");
    card.className = "ce-mkt-card";
    card.style.marginTop = "16px";

    var row = document.createElement("div");
    row.className = "ce-mkt-row";
    row.style.cursor = "default";

    var body = document.createElement("div");
    body.className = "ce-mkt-body";

    var statusText = "";
    if (stateKind === "checking for updates") {
      statusText = t("otaChecking");
    } else if (stateKind === "downloading" || stateKind === "available for download") {
      statusText = t("otaDownloadingPrefix") + remVer + (prog >= 0 ? " (" + prog + "%)…" : "…");
    } else if (stateKind === "ready" && remVer) {
      statusText = t("otaReadyPrefix") + remVer + t("otaReadySuffix");
    } else {
      statusText = "v" + instVer + " · ARM64 · " + t("otaIdleSuffix");
    }

    body.innerHTML =
      '<div class="ce-mkt-name-row"><span class="ce-mkt-name">' +
      escapeHtml(t("otaTitle")) +
      "</span></div>" +
      '<div class="ce-mkt-desc">' + escapeHtml(statusText) + "</div>";

    var right = document.createElement("div");
    right.className = "ce-mkt-right";

    if (stateKind === "checking for updates" || stateKind === "downloading" || stateKind === "available for download") {
      var sp = document.createElement("span");
      sp.className = "ce-spinner";
      right.appendChild(sp);
    } else if (stateKind === "ready" && remVer) {
      var instBtn = document.createElement("button");
      instBtn.type = "button";
      instBtn.className = "ce-btn primary";
      instBtn.style.cssText = "min-height:34px;padding:0 12px;font-size:12px;";
      instBtn.textContent = t("otaInstallVerPrefix") + remVer;
      instBtn.onclick = function () {
        if (rpc && rpc.applyUpdate) rpc.applyUpdate();
      };
      right.appendChild(instBtn);
    } else {
      var chkBtn = document.createElement("button");
      chkBtn.type = "button";
      chkBtn.className = "ce-btn";
      chkBtn.style.cssText = "min-height:34px;padding:0 12px;font-size:12px;";
      chkBtn.textContent = t("otaCheckBtn");
      chkBtn.onclick = function () {
        if (rpc && rpc.checkForUpdates) rpc.checkForUpdates(true);
      };
      right.appendChild(chkBtn);
    }

    const repo = document.createElement("button");
    repo.type = "button";
    repo.className = "ce-mkt-desc";
    repo.style.cssText = "border:none;background:transparent;padding:4px 0;color:inherit;text-decoration:underline;overflow-wrap:anywhere";
    repo.textContent = "Sharl210/codex-android";
    repo.onclick = () => rpc?.openUrl("https://github.com/Sharl210/codex-android/releases/latest");
    body.append(repo);
    const last = document.createElement("div");
    last.className = "ce-mkt-desc";
    const reasons = isZh ? {network:"网络连接失败", rate:"GitHub 请求受限", asset:"发布附件尚未就绪", verification:"安装包校验失败"} :
      {network:"Network error", rate:"Rate limited", asset:"Assets unavailable", verification:"Verification failed"};
    const result = reasons[st.error] || (st.result === "up-to-date" ? (isZh ? "已是最新版本" : "Up to date") : "");
    last.textContent = [stateKind !== "idle" && "v" + instVer, st.lastCheck && new Date(st.lastCheck).toLocaleString(), result].filter(Boolean).join(" · ");
    body.append(last);
    if (stateKind === "ready") {
      const again = document.createElement("button");
      again.className = "ce-btn";
      again.type = "button";
      again.textContent = t("otaCheckBtn");
      again.onclick = () => rpc?.checkForUpdates(true);
      body.append(again);
    }
    row.appendChild(body);
    row.appendChild(right);
    card.appendChild(row);
    otaSectionEl.appendChild(card);
  }

  function syncOtaSettingsCard() {
    if (!IS_SUBPANEL) return;
    var host = findGeneralSettingsHost();
    if (!host) {
      if (otaSectionEl && otaSectionEl.parentNode) {
        otaSectionEl.parentNode.removeChild(otaSectionEl);
      }
      return;
    }
    if (!otaSectionEl) {
      otaSectionEl = document.createElement("section");
      otaSectionEl.id = "ce-ota-update-section";
      readInitialOtaState();
    }
    if (otaSectionEl.parentNode !== host) {
      host.appendChild(otaSectionEl);
      window.__ceProcesses?.(host,apiGet,isZh);
      renderOtaSettingsCard();
    }
  }

  function renderMainOtaReadyBanner() {
    if (IS_SUBPANEL) return;
    var st = currentOtaState || {};
    if (st.type !== "ready" || !st.version || st.version === otaDismissedVer) {
      if (otaBannerEl && otaBannerEl.parentNode) otaBannerEl.parentNode.removeChild(otaBannerEl);
      return;
    }
    if (!otaBannerEl) {
      otaBannerEl = document.createElement("div");
      otaBannerEl.id = "ce-ota-banner";
      otaBannerEl.style.cssText =
        "position:fixed;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147483644;" +
        "display:flex;width:max-content;box-sizing:border-box;align-items:center;gap:8px;padding:6px 8px 6px 14px;border-radius:22px;" +
        "background:var(--ce-bg-primary,Canvas);color:var(--ce-fg-primary,CanvasText);border:1px solid var(--ce-border);" +
        "box-shadow:0 4px 18px rgba(0,0,0,0.14);font-size:13px;max-width:calc(100vw - 24px);";
    }
    otaBannerEl.innerHTML = "";
    var lbl = document.createElement("span");
    lbl.style.cssText = "min-width:0;overflow-wrap:anywhere;line-height:1.4";
    lbl.textContent = t("otaBannerPrefix") + st.version + t("otaBannerSuffix");
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ce-btn primary";
    btn.style.cssText = "flex:none;white-space:nowrap;min-height:36px;padding:0 13px;font-size:13px;";
    btn.textContent = t("installBtn");
    btn.onclick = function () {
      var rpc = getHostRpc();
      if (rpc && rpc.applyUpdate) rpc.applyUpdate();
    };
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.style.cssText = "background:none;border:none;color:inherit;opacity:0.65;padding:2px 4px;cursor:pointer;font-size:14px;line-height:1;";
    closeBtn.style.flex="none";closeBtn.style.minWidth=closeBtn.style.minHeight="36px";closeBtn.setAttribute("aria-label",t("close"));
    closeBtn.textContent = "×";
    closeBtn.onclick = function () {
      otaDismissedVer = st.version;
      if (otaBannerEl && otaBannerEl.parentNode) otaBannerEl.parentNode.removeChild(otaBannerEl);
    };
    otaBannerEl.appendChild(lbl);
    otaBannerEl.appendChild(btn);
    otaBannerEl.appendChild(closeBtn);
    if (!otaBannerEl.parentNode) document.body.appendChild(otaBannerEl);
  }

  function handleUpdaterState(stateObj) {
    if (!stateObj) return;
    var parsed = stateObj;
    if (typeof stateObj === "string") {
      try { parsed = JSON.parse(stateObj); } catch (_) { return; }
    }
    currentOtaState = parsed || { type: "idle" };
    if (IS_SUBPANEL) {
      renderOtaSettingsCard();
    } else {
      renderMainOtaReadyBanner();
      if (subFrameEl && subFrameEl.contentWindow && subFrameEl.contentWindow.__ceOnUpdaterStateChanged) {
        try { subFrameEl.contentWindow.__ceOnUpdaterStateChanged(currentOtaState); } catch (_) {}
      }
    }
  }
  window.__ceOnUpdaterStateChanged = handleUpdaterState;

  let settingsDetail=false,settingsScroll=0;
  function remoteFiles(request) {
    return new Promise((resolve,reject)=>{
      const id="sftp_"+crypto.randomUUID();
      pendingCallbacks[id]=res=>res.error ? reject(Error(res.error)) : resolve(res);
      if(!getBridge()?.remoteFilesAuth?.(BRIDGE_TOKEN,id,JSON.stringify(request))){
        delete pendingCallbacks[id];reject(Error(isZh?"服务不可用":"Service unavailable"));
      }
    });
  }

  function openSettingsPage(title, mount) {
    if (IS_SUBPANEL || !settingsPanel || settingsPage || !subSheetEl?.classList.contains("open")) return;
    const previousTitle=subTitleEl.textContent;
    const actions=subTitleEl.nextElementSibling;
    const list=subFrameEl.contentDocument?.querySelector("[data-settings-nav-scroll-container]");
    const scroll=list?.scrollTop;
    const page=optionNode(subSheetEl,"main");
    page.className="ce-settings-page";
    page.setAttribute("aria-label",title);
    page.tabIndex=-1;
    subTitleEl.textContent=title;
    subFrameEl.hidden=true;
    const view=mount(page,actions);
    settingsPage={
      back(){
        if (!view.back()) this.close();
        return true;
      },
      close(){
        view.dispose();
        settingsPage=null;
        page.remove();
        actions.replaceChildren();
        subTitleEl.textContent=previousTitle;
        subFrameEl.hidden=false;
        if (list?.isConnected) {
          list.scrollTop=scroll;
          list.querySelector("[data-ce-linux]")?.focus({preventScroll:true});
        }
      }
    };
    page.focus({preventScroll:true});
  }

  window.__ceLinuxSettings=function(){
    const tr=(cn,en)=>isZh?cn:en;
    let closed=false,timer,loading=false,editing=false,scroll=0,model={},packages=[],snapshot="";
    const size=n=>!(n>=0)?"—":n>=1073741824?(n/1073741824).toFixed(2)+" GiB":(n/1048576).toFixed(1)+" MiB";
    openSettingsPage(tr("Linux 沙盒","Linux sandbox"),(body,header)=>{
      const box=optionNode(body,"section");
      box.className="ce-options ce-linux";
      const button=(parent,label,click)=>{
        const b=optionNode(parent,"button",label);
        b.type="button";b.onclick=click;
        return b;
      };
      const reload=button(header,"",()=>{
        const icon=reload.firstElementChild;
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
          icon.getAnimations().forEach(animation=>animation.cancel());
          icon.animate([{transform:"rotate(0)"},{transform:"rotate(360deg)"}],
            {duration:490,easing:"cubic-bezier(.22,.68,.32,1)"});
        }
        load({refresh:true});
      });
      reload.className="ce-linux-refresh";
      reload.setAttribute("aria-label",tr("刷新沙盒状态","Refresh sandbox status"));
      reload.innerHTML='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10a8.2 8.2 0 1 0-.45 5.35"/><path d="M20 4.7V10h-5.3"/></svg>';
      const status=optionNode(box,"small",tr("正在准备 Debian 13…","Preparing Debian 13…"));
      status.setAttribute("role","status");
      const dashboard=optionNode(box,"div");
      dashboard.hidden=true;
      const stats=optionNode(dashboard,"div");
      stats.className="ce-linux-stats";
      function metric(label){
        const col=optionNode(stats,"div");
        optionNode(col,"small",label);
        return optionNode(col,"strong","—");
      }
      const disk=metric(tr("存储占用","Storage")),ram=metric(tr("运行内存 · PSS","Memory · PSS"));
      const diskNote=optionNode(disk.parentElement,"small");
      const details=optionNode(dashboard,"details");
      const count=optionNode(details,"summary");
      const search=optionNode(details,"input");
      search.type="search";
      search.placeholder=tr("搜索软件包","Search packages");
      search.setAttribute("aria-label",search.placeholder);
      const items=optionNode(details,"div");
      items.className="ce-linux-packages";
      function filter(){
        items.replaceChildren();
        if(!details.open)return;
        const query=search.value.trim().toLowerCase();
        for(const [name,version,arch,kib] of packages){
          if(!name.toLowerCase().includes(query))continue;
          const row=optionNode(items,"div",name);
          optionNode(row,"small",[version,arch,kib?size(Number(kib)*1024):""].filter(Boolean).join(" · "));
        }
        if(!items.childElementCount)optionNode(items,"small",tr("未找到软件包","No matching packages"));
      }
      details.ontoggle=search.oninput=filter;
      const directory=button(dashboard,"",()=>edit(true));
      directory.className="ce-linux-line";
      optionNode(directory,"span",tr("起始目录","Start directory"));
      const path=optionNode(directory,"code");
      const head=optionNode(dashboard,"div");
      head.className="ce-linux-line";
      optionNode(head,"strong",tr("环境变量","Environment"));
      const add=button(head,tr("＋ 添加","＋ Add"),()=>edit(false));
      const scope=optionNode(dashboard,"select");
      scope.setAttribute("aria-label",tr("变量来源","Variable source"));
      const note=optionNode(dashboard,"small");
      const vars=optionNode(dashboard,"div");
      const legacy=optionNode(dashboard,"div");
      const editor=optionNode(box,"form");
      editor.hidden=true;
      const reset=button(dashboard,tr("重置沙盒","Reset sandbox"),()=>load({action:"reset",refresh:true}));
      reset.className="ce-linux-reset";
      function display(){
        const id=scope.value, current=model.sessions[id]||model.env;
        add.hidden=!!id;
        note.textContent=id?tr("当前终端上次返回提示符时的值","Last prompt in this terminal"):
          tr("保存到 /etc/environment。新命令直接读取，已打开的终端在下次返回提示符时同步。","Saved to /etc/environment. Open terminals sync at the next prompt.");
        const signature=JSON.stringify([id,current]);
        if(snapshot===signature)return;
        snapshot=signature;
        vars.replaceChildren();
        for(const [name,value] of Object.entries(current).sort(([a],[b])=>a.localeCompare(b))){
          const row=id?optionNode(vars,"div"):button(vars,"",()=>edit(false,name,value));
          row.className="ce-linux-var";
          optionNode(row,"code",name);
          optionNode(row,"small",value||tr("空值","Empty"));
        }
      }
      scope.onchange=display;
      function back(){
        editing=false;
        editor.replaceChildren();editor.hidden=true;dashboard.hidden=false;reload.disabled=false;
        body.scrollTop=scroll;
      }
      function edit(dir,key="",previous=null){
        scroll=body.scrollTop;
        editing=true;
        editor.hidden=false;dashboard.hidden=true;reload.disabled=true;
        editor.replaceChildren();body.scrollTop=0;
        const field=(label,value)=>{
          const input=optionNode(optionNode(editor,"label",label),"input");
          input.value=value;input.spellcheck=false;input.dir="ltr";input.autocapitalize="none";
          return input;
        };
        const name=dir?null:field(tr("变量名","Name"),key);
        if(name){name.required=true;name.readOnly=!!key;name.pattern="[A-Za-z_][A-Za-z0-9_]*";}
        const value=field(dir?tr("起始目录","Start directory"):tr("变量值","Value"),dir?model.cwd:previous||"");
        value.required=dir;
        const footer=optionNode(editor,"footer");
        button(footer,tr("取消","Cancel"),()=>{back();load();});
        if(key)button(footer,tr("删除","Delete"),()=>load({action:"environment",key,previous,remove:true}));
        optionNode(footer,"button",tr("保存","Save")).type="submit";
        editor.onsubmit=e=>{
          e.preventDefault();
          load(dir?{action:"directory",path:value.value}:{action:"environment",key:name.value,previous,value:value.value});
        };
        (dir||key?value:name).focus();
      }
      function render(data){
        model=data;
        dashboard.hidden=false;
        const measured=Number.isFinite(data.storage)&&data.storage>0;
        disk.textContent=measured?size(data.storage):tr("暂不可用","Unavailable");
        diskNote.hidden=measured&&!data.storagePartial;
        diskNote.textContent=measured?tr("仅计可读部分","Readable files only"):tr("请点右上角刷新","Tap refresh to retry");
        ram.textContent=size(data.pss);
        status.textContent="Debian 13 · "+data.processes+tr(" 个进程"," processes")+
          (data.sampled<data.processes?tr(" · 部分内存不可读"," · Partial PSS"):"");
        count.textContent=tr("已安装软件包","Installed packages")+" · "+(data.count??"—");
        if(data.packages||!data.stamp){packages=data.packages||[];filter();}
        path.textContent=data.cwd;
        const ids=Object.keys(data.sessions);
        if(JSON.stringify(ids)!==scope.dataset.ids){
          const old=scope.value;
          scope.dataset.ids=JSON.stringify(ids);scope.replaceChildren();
          scope.add(new Option(tr("全局 · /etc/environment","Global · /etc/environment"),""));
          for(const id of ids)scope.add(new Option(tr("终端 ","Terminal ")+"PID "+id,id));
          scope.value=ids.includes(old)?old:"";
        }
        scope.hidden=!ids.length;
        display();
        if(legacy.dataset.state!==data.migration){
          legacy.dataset.state=data.migration;legacy.replaceChildren();
          if(data.migration==="failed"){
            optionNode(legacy,"small",tr("旧工作区未导入。请检查空间和符号链接，原数据保留在旧组件中。","Old workspace not copied. Check free space and links. The original is intact."));
            button(legacy,tr("重试导入到 /work/legacy","Retry into /work/legacy"),()=>load({action:"recover"}));
          }else if(data.migration)optionNode(legacy,"small",tr("旧工作区已复制到 ","Previous workspace copied to ")+(data.migration==="copied"?"/work":"/work/legacy"));
        }
      }
      let pending;
      async function load(change={}){
        if(closed)return;
        if(loading){if(change.action||change.refresh)pending=change;return;}
        if(editing&&!change.action)return;
        loading=true;clearTimeout(timer);
        if(change.action){
          status.textContent=change.action==="reset"?tr("等待确认或重建…","Confirming or rebuilding…"):tr("保存中…","Saving…");
          dashboard.inert=editor.inert=true;
        }
        try{
          const result=await remoteFiles({op:"linuxSettings",action:"settings",stamp:model.stamp,...change});
          if(closed)return;
          if(result.cancelled){render(model);return;}
          if(editing&&!change.action)return;
          if(editing)back();
          render(result);
        }catch(e){
          if(!closed)status.textContent=e.message;
        }finally{
          loading=false;
          dashboard.inert=editor.inert=false;
          if(!closed&&pending){const next=pending;pending=null;load(next);}
          else if(!closed&&!editing)timer=setTimeout(()=>{if(!document.hidden)load();},2000);
        }
      }
      const visible=()=>{if(!document.hidden&&!editing&&!closed)load({refresh:true});};
      document.addEventListener("visibilitychange",visible);
      load({refresh:true});
      return {
        back(){
          if (!editing) return false;
          if (!editor.inert) { back();load(); }
          return true;
        },
        dispose(){
          closed=true;
          clearTimeout(timer);
          document.removeEventListener("visibilitychange",visible);
        }
      };
    });
  };

  function syncMobileSettings() {
    const list=document.querySelector("[data-settings-nav-scroll-container]");
    const nav=list?.closest("nav");
    if (!nav) return;
    window.parent.__ceSettingsReady?.();
    let side=nav;
    while (side.parentElement && side.parentElement.id!=="root") {
      const peers=[...side.parentElement.children].filter(node=>node!==side &&
        !node.matches("style,script,[hidden]") && (node.matches("main,[data-settings-panel]") ||
        node.querySelector("main,[data-settings-panel],[data-settings-search-entry],.ce-appearance") ||
        node.classList.contains("ce-pref-body") || node.classList.contains("flex-1")));
      if (peers.length) {
        side.classList.add("ce-pref-nav");
        for (const peer of peers) peer.classList.add("ce-pref-body");
        break;
      }
      side=side.parentElement;
    }
    if (nav.dataset.ceBound) return;
    nav.dataset.ceBound="true";
    nav.addEventListener("click",event=>{
      const row=event.target.closest("[data-settings-panel-slug],button,[role=button],a");
      if (!row || row.hasAttribute("data-ce-linux") || !list.contains(row) || row.matches(":disabled,[aria-disabled=true],a[target=_blank]") ||
          !matchMedia("(max-width:700px)").matches || !side.classList.contains("ce-pref-nav")) return;
      settingsScroll=list.scrollTop;
      settingsDetail=true;
      document.body.classList.add("ce-pref-detail");
    },true);
  }
  window.__ceSettingsBack=()=>{
    if (!settingsDetail) return false;
    settingsDetail=false;
    document.body.classList.remove("ce-pref-detail");
    const list=document.querySelector("[data-settings-nav-scroll-container]");
    if (list) list.scrollTop=settingsScroll;
    return matchMedia("(max-width:700px)").matches;
  };

  function syncDomIntegrations() {
    if (IS_SUBPANEL) {
      syncMobileSettings();
      syncNativeArm64Marketplace();
      syncOtaSettingsCard();
    } else {
      ensureComposerWorkspaceSlot();
    }
    if (workbench) workbench.sync();
  }

  window.__ceSystemBack = function () {
    if (window.__ceMenuBack?.() || window.__ceCloseThreadActions?.() || window.__ceOutlineBack?.()) return;
    if (returnFromPage) return returnFromPage();
    const editor = document.querySelector(".ce-edit-page[open]");
    if (editor) return editor.close();
    if (window.__ceAutomationBack?.(false)) return;
    if (workbench?.cancelExit()) return;
    if (wsPopoverEl?.classList.contains("open")) return closeWorkspacePopover();
    if (backdropEl?.classList.contains("open")) return closeDialog();
    if (subSheetEl?.classList.contains("open")) return closeSubPanelSheet();
    const popup = [...document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"], [role="alertdialog"]')]
      .reverse().find(el => el.getClientRects().length && !el.closest('[inert],[aria-hidden="true"],[data-state="closed"]'));
    if (popup) {
      const target = popup.contains(document.activeElement) ? document.activeElement : popup;
      const escape = new KeyboardEvent("keydown", {key:"Escape", code:"Escape", bubbles:true, cancelable:true});
      target.dispatchEvent(escape);
      if (!escape.defaultPrevented && popup.isConnected) {
        const trigger = popup.id && document.querySelector('[aria-expanded="true"][aria-controls="' + CSS.escape(popup.id) + '"]');
        if (trigger) trigger.click();
        else popup.querySelector('button[aria-label="Close"],button[aria-label="关闭"],button[aria-label="إغلاق"]')?.click();
      }
      return;
    }
    return workbench?.systemBack();
  };

  window.addEventListener("popstate", function () {
    if (suppressPopStateCount > 0) {
      suppressPopStateCount--;
      return;
    }
    if (overlayHistoryDepth > 0) overlayHistoryDepth--;
    if (window.__ceAutomationBack?.(true)) return;
    closeWorkspacePopover();
    if (backdropEl && backdropEl.classList.contains("open")) closeDialog(true);
    else if (subSheetEl && subSheetEl.classList.contains("open")) closeSubPanelSheet(true);
    else if (workbench && !workbench.onBack()) workbench.onRoute(location.pathname + location.search + location.hash);
  });

  window.addEventListener("ce:host-event", function (ev) {
    if (IS_SUBPANEL) return;
    var pkt = (ev && ev.detail) || {};
    var kind = pkt.__ce_host_event;
    if (kind === "workspace_changed" && pkt.workspace) {
      setWorkspaceState(pkt.workspace);
    } else if (kind === "open_external" && pkt.url) {
      var rpc = getHostRpc();
      if (rpc) rpc.openUrl(pkt.url);
    } else if (kind === "toast" && pkt.text) {
      showToast(pkt.text);
    } else if (kind === "show_open_dialog") {
      handleShowOpenDialog(pkt);
    } else if (kind === "panel_disposed" && pkt.panelId && pkt.panelId === activeSubPanelId) {
      activeSubPanelId = null;
      settingsPanel = false;
      settingsPage?.close();
      window.__ceSettingsReady();
      if (subSheetEl?.classList.contains("open")) closeSubPanelSheet();
      else releaseSubPanel();
    } else if (kind === "open_preview") {
      if (pkt.kind === "subpanel" && pkt.panelId) {
        openSubPanelSheet(pkt.panelId, pkt.title || "Codex");
      } else if (pkt.kind === "reload") {
        window.location.reload();
      } else if (pkt.kind === "file" && pkt.filePath) {
        if (pkt.byPath && typeof window.__ceOpenReadFile === "function") {
          window.__ceOpenReadFile({path:pkt.filePath});
        } else if (!pkt.byPath || !window.__CE_IS_SUBPANEL__) {
          openFileEditorDialog(pkt.filePath, pkt.content, pkt.title);
        }
      } else if (pkt.kind === "diff") {
        openDialog(pkt.title || t("changesTitle"), function (container) {
          var pre = document.createElement("pre");
          pre.dir = "ltr";
          pre.style.cssText = "margin:0;padding:10px;border-radius:8px;background:rgba(0,0,0,0.25);font-family:var(--vscode-editor-font-family);font-size:11.5px;overflow-x:auto;white-space:pre-wrap;text-align:left;";
          pre.textContent = pkt.rightText || "";
          container.appendChild(pre);
        });
      }
    }
  });

  function installHistoryRouteHook() {
    ["pushState", "replaceState"].forEach(function (fnName) {
      var orig = window.history[fnName];
      if (typeof orig !== "function") return;
      window.history[fnName] = function () {
        var res = orig.apply(this, arguments);
        if (workbench && arguments[2] && !(arguments[0] && arguments[0].__ceOverlay)) {
          var route = new URL(arguments[2], location.href);
          workbench.onRoute(route.pathname + route.search + route.hash);
        }
        return res;
      };
    });
  }

  function boot() {
    applyDocumentDirection();
    injectStyles();
    applyResolvedTheme(getBridge()?.getTheme?.() || INITIAL_THEME);
    paintAppearance();
    if (WORKBENCH_ENABLED && typeof window.__ceMountWorkbench === "function") {
      window.__ceOutlineTick = fast => getBridge()?.outlineTick?.(BRIDGE_TOKEN, fast);
      workbench = window.__ceMountWorkbench({
        holdTime: getBridge()?.holdDelay?.(BRIDGE_TOKEN),
        haptic: () => getBridge()?.holdFeedback?.(BRIDGE_TOKEN),

        openPage: (address,rows,thread,busy) => getBridge()?.openShortcutAuth?.(BRIDGE_TOKEN,address,rows,thread,busy),
        remoteFiles,
        engineStatus: ()=>getBridge()?.browserEngineStatus?.(BRIDGE_TOKEN) || "unavailable",
        positionBrowser: (...args)=>getBridge()?.positionBrowser?.(BRIDGE_TOKEN,...args),
        manageSsh: (thread,busy)=>getBridge()?.manageSsh?.(BRIDGE_TOKEN,thread,busy),
        share: (title,text) => getBridge()?.shareChatAuth?.(BRIDGE_TOKEN,title,text),
        locale: currentLocale,
        workspace: currentWorkspace,
        theme: function () { return currentTheme; },
        pushBack: function () { pushOverlayHistory("workbench"); },
        popBack: popOverlayHistory,
        rename: function (title, save, section=false) {
          const zh = currentLocale.startsWith("zh");
          const ar = currentLocale.startsWith("ar");
          const label = section ? (title ? (zh?"重命名分区":"Rename section") : (zh?"新建分区":"New section")) : zh ? "重命名对话" : ar ? "إعادة تسمية المحادثة" : "Rename chat";
          openDialog(label, container => {
            const form = document.createElement("form");
            form.className = "ce-rename";
            const input = document.createElement("input");
            input.setAttribute("aria-label",label);
            input.value = title;
            const button = document.createElement("button");
            button.textContent = section && !title ? (zh?"创建":"Create") : zh ? "保存" : ar ? "حفظ" : "Save";
            const update = () => { button.disabled = !input.value.trim() || input.value.trim() === title.trim(); };
            input.oninput = update;
            update();
            form.onsubmit = async event => {
              event.preventDefault();
              if (button.disabled) return;
              button.disabled = input.readOnly = true;
              try {
                if (await save(input.value.trim())===false) { input.readOnly=false; update(); return; }
                if (form.isConnected && backdropEl.classList.contains("open")) closeDialog();
              } catch {
                input.readOnly = false;
                update();
                showToast(zh ? "重命名失败，请重试" : "Could not rename chat");
              }
            };
            const cancel=optionNode(form,"button",zh?"取消":"Cancel");
            cancel.type="button";
            cancel.onclick=()=>closeDialog();
            form.prepend(input);
            form.append(button);
            container.append(form);
            requestAnimationFrame(() => { input.focus(); input.select(); });
          }, null, 440);
        },
        openAutomations: function (threadId) {
          const options = {
            threadId,
            alarmStatus: () => getBridge()?.automationAlarmAuth?.(BRIDGE_TOKEN,false) || "unavailable",
            requestAlarm: () => getBridge()?.automationAlarmAuth?.(BRIDGE_TOKEN,true),
            pushBack: () => pushOverlayHistory("automations"), popBack: popOverlayHistory
          };
          window.__ceOpenAutomations(options);
          if (threadId) Promise.resolve().then(() => window.__ceSourceSettings?.(threadId))
            .then(source => {
              if (source) Object.assign(options, {title:source.title,model:source.model,effort:source.effort});
            }).catch(() => {});
        },
        openPlugins: function () {
          if (typeof window.__ceOpenAndroidPlugins === "function") window.__ceOpenAndroidPlugins();
          else showToast(t("bridgeUnavailable"));
        },
        positionTerminal: function (workspace, x, y, width, height, thread, target) {
          var bridge = getBridge();
          try {
            return Boolean(BRIDGE_TOKEN && bridge && typeof bridge.positionTerminal === "function" &&
              bridge.positionTerminal(BRIDGE_TOKEN, workspace, x, y, width, height, thread || "", target || ""));
          } catch (_) { return false; }
        },
        chooseViewer: function (workspace, path) {
          try { return getBridge().chooseViewer(BRIDGE_TOKEN, workspace.replace(/[/]+$/, "") + "/" + path); }
          catch (_) { return false; }
        }
      });
    }
    installHistoryRouteHook();
    syncDomIntegrations();

    // Throttled MutationObserver (120ms trailing) so streaming replies never trigger per-frame layout work
    var rootNode = document.getElementById("root") || document.body;
    var syncTimer = null;
    var obs = new MutationObserver(function (records) {
      if (syncTimer || document.hidden) return;
      if (records.every(record => record.type === "childList" &&
          record.target.nodeType === 1 && record.target.closest('pre,code,[data-message-id],.markdown'))) return;
      syncTimer = setTimeout(function () {
        syncTimer = null;
        syncDomIntegrations();
      }, 120);
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) syncDomIntegrations(); });
    obs.observe(rootNode, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["data-conversation-id", "data-ce-active-thread", "aria-hidden", "inert"] });

    if (!IS_SUBPANEL) {
      apiGet("/api/info").then(function (info) {
        if (info && info.workspace) setWorkspaceState(info.workspace);
      }).catch(function () {});

      if (workbench && window.__CE_INITIAL_AUTH__?.authenticated) {
        window.__ceOpenStartup = target => workbench.fromStartup(target);
        window.__ceProtectionTap = () => {
          closeSubPanelSheet(false, true);
          workbench.resumeProtectedChat();
          return true;
        };
      }
      var b = getBridge();
      if (b && typeof b.onUiReady === "function") {
        performance.mark("ce-boot");
        if (window.__ceOpenStartup && b.onHomeReady) {
          watchHome(rootNode, () => b.onHomeReady());
        }
        let released=false;
        const ready=()=>{
          if (released) return;
          released=true;
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            performance.mark("ce-first-ui");
            b.onUiReady();
          }));
        };
        let pending=false;
        const editorSelector='.ProseMirror[contenteditable="true"],textarea[data-conversation-id]:not(:disabled):not([readonly])';
        const measure=new MutationObserver(check);
        function check() {
          if (!released && rootNode.querySelector('[data-ce-history],[data-ce-settings],[data-content-search-unit-key],[data-user-message-bubble]')) {
            performance.mark("ce-history-visible");
            ready();
          }
          if (pending || !rootNode.querySelector(editorSelector)) return;
          pending=true;
          requestAnimationFrame(function probe() {
            pending=false;
            if (document.hidden) return;
            for (const node of rootNode.querySelectorAll(editorSelector)) {
              if (node.closest('[inert],[aria-hidden="true"]')) continue;
              const rect=node.getBoundingClientRect();
              if (!rect.width || !rect.height) continue;
              const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
              if (!hit || !node.contains(hit)) continue;
              measure.disconnect();
              clearTimeout(stop);
              document.removeEventListener("visibilitychange",check);
              workbench?.sync();
              performance.mark("ce-composer-interactive");
              ready();
              b.onComposerReady?.();
              window.dispatchEvent(new Event("ce:interactive"));
              return;
            }
          });
        }
        const stop=setTimeout(()=>{
          measure.disconnect();
          document.removeEventListener("visibilitychange",check);
        },30000);
        measure.observe(rootNode,{childList:true,subtree:true,attributes:true,
          attributeFilter:["contenteditable","inert","aria-hidden","disabled","readonly"]});
        document.addEventListener("visibilitychange",check);
        check();
        setTimeout(ready,2200);
      }
    }
  }

  function watchHome(root, ready) {
    let pending = false, finished = false;
    const observer = new MutationObserver(schedule);
    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      observer.disconnect();
      ready();
    }
    function schedule() {
      if (pending || finished) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (finished || document.hidden) return;
        const title = root.querySelector(".ce-agent-path .ce-wb-current, .ce-home-title, [data-ce-outline-title]");
        if (!title?.getClientRects().length) return;
        if ([...root.querySelectorAll("[data-thread-title]")].some(node =>
              node.getClientRects().length && !node.closest("[inert]") &&
              !/^(?:新聊天|新对话|New chat|New thread)?$/i.test(node.textContent.trim()))) {
          finish();
        }
      });
    }
    // Empty or renamed histories may have no matching title.
    const timeout = setTimeout(finish, 8000);
    observer.observe(root, {childList:true,subtree:true,characterData:true});
    schedule();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
