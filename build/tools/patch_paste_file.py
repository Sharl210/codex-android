"""Attach large clipboard text in the pinned Codex composer before ProseMirror parses it."""

ASSETS = ("assets/async/752753.e8e1981423.js",)
ANCHOR = b'(0,p.useEffect)(()=>{let e=aA.X(sv,dG,d$);return lS&&sv.addPastedTextHandler(vP,'

# aAgP.ComposerContent owns both the editor and the scoped attachment actions.
# The normal add-context-file listener uses dH([file]). Give it the reserved
# order slot so simultaneous pastes keep their positions even if writes race.
PASTE = br"""
(0,p.useLayoutEffect)(function ceBindPasteFile() {
  const {view} = sv;
  const {dom} = view;
  const pending = new Set();
  let mounted = true;

  async function attach(text) {
    const generation = dM.current;
    const revision = on.get(td.T);
    const id = sh.A();
    const slot = nG.X("pending", id);
    const request = new AbortController();
    const operation = cv.M(on, {id, hostId:iH, onCancel:() => request.abort()});
    pending.add(operation);
    const current = () => mounted && sv.isInputActive && operation.isPending() &&
      dM.current === generation && on.get(td.T) === revision && to.a(on) === ra;
    try {
      const label = sF.formatMessage({
        id:"composer.fileAttachment.pastedTextLabel", defaultMessage:"Pasted text.txt"
      });
      td.l1(on, [slot]);
      dk(files => [...files, {id, label}]);
      const response = await fetch("/api/workbench/paste", {
        method:"POST", credentials:"same-origin", redirect:"error",
        headers:{"Content-Type":"text/plain; charset=utf-8"},
        body:text, signal:request.signal
      });
      if (!response.ok) throw Error();
      const {path, name, error} = await response.json();
      if (!current()) return;
      if (error || typeof path !== "string" || !path.startsWith("/") ||
          typeof name !== "string" || !name.endsWith(".txt") ||
          name !== path.slice(path.lastIndexOf("/") + 1)) throw Error();
      const file = {label:name, path, fsPath:path};
      if (!dH([file], new Map([[file, slot]]))) throw Error();
      operation.succeed();
    } catch {
      if (current()) on.get(Z.I).danger(sF.formatMessage({
        id:"composer.fileAttachment.pastedTextError",
        defaultMessage:"Large pasted text could not be attached"
      }), {errorAnalytics:{toastId:"composer.fileAttachment.pastedTextError"}});
    } finally {
      pending.delete(operation);
      operation.fail();
      td.pQ(on, [slot]);
      dk(files => files.filter(file => file.id !== id));
      dA.current.delete(id);
    }
  }

  function capture(event) {
    if (event.defaultPrevented || !event.cancelable || !sv.isInputActive ||
        !view.editable || dom.closest("[inert]")) return;
    if (event.type === "beforeinput" && event.inputType !== "insertFromPaste") return;
    const data = event.clipboardData ?? event.dataTransfer;
    if (data?.files?.length || (data && tc.a(data))) return;
    const text = data?.getData("text/plain") || event.data;
    if (!text || (text.length <= 5120 && new TextEncoder().encode(text).byteLength <= 5120)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void attach(text);
  }

  for (const text of sv.cePendingText?.splice(0) ?? []) void attach(text);
  dom.addEventListener("paste", capture, true);
  dom.addEventListener("beforeinput", capture, true);
  return () => {
    mounted = false;
    dom.removeEventListener("paste", capture, true);
    dom.removeEventListener("beforeinput", capture, true);
    for (const operation of pending) operation.fail();
  };
}, [sv, on, ra, rs, iH, dM, dA, dH, dk, sF]);
"""


def patch(name: str, original: bytes) -> bytes:
    if name not in ASSETS:
        return original
    if original.count(ANCHOR) != 1 or b"ceBindPasteFile" in original:
        raise ValueError(f"Unexpected composer paste handler in {name}")
    scope = original[original.index(b"aAgP(e,t,n){"):original.index(ANCHOR)]
    for symbol in (
        b'ComposerContent:()=>gK', b'p=n("PsLZ")', b'tc=n("NySd")', b'cv=n("uIyc")',
        b'nG=n("A8Az")', b'sh=n("DD2M")', b'td=n("Tx0J")', b'to=n("Sd8U")', b'Z=n("SGsN")',
        b'on=r.g(to.P)', b'sv=ol.a()', b'conversationId:ra,isElectron:rr,isSideChat:rs',
        b'attachmentGenRef:dM,canceledPendingFileAttachmentIdsRef:dA',
        b'addFileDescriptorsAsMentions:dH', b'setPendingFileAttachments:dk',
        b'executionHostId:iH,intl:sF', b'dH([e.file])',
    ):
        if symbol not in scope:
            raise ValueError(f"Missing composer paste dependency in {name}: {symbol!r}")
    return original.replace(ANCHOR, PASTE + ANCHOR, 1)
