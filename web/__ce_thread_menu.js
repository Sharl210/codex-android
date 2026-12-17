(function () {
  "use strict";

  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  // The extension invokes this hook when opening its own conversation action menu.
  window.__ceInstallThreadMenu = function ({ getPinned, setPinned, label, onError }) {
    window.__ceThreadMenuPinItem = async function (value) {
      if (typeof value !== "string" || !UUID.test(value)) return null;
      const id = value.toLowerCase();
      let pinned;
      try {
        pinned = await getPinned(id);
      } catch (_) {
        return null;
      }
      if (typeof pinned !== "boolean") return null;
      const action = pinned ? "unpin-thread" : "pin-thread";
      return {
        id: action,
        message: { id: "android.workbench." + action, defaultMessage: pinned ? label.unpin : label.pin },
        selectAfterClose: true,
        onSelect() {
          Promise.resolve().then(() => setPinned(id, !pinned)).catch(onError);
        }
      };
    };
  };
})();
