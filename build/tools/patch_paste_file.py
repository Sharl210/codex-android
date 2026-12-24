"""Attach large clipboard text in the pinned Codex composer before ProseMirror parses it."""

ASSETS = ("assets/async/414724.075ac7fbda.js",)
ANCHOR = b'(0,m.useEffect)(()=>{let e=aT.X(sM,dZ,d0);return lR&&sM.addPastedTextHandler(vF,'

# nJgF.ComposerContent owns both the editor and the scoped attachment actions.
# The normal add-context-file listener uses dQ([file]). Give it the reserved
# order slot so simultaneous pastes keep their positions even if writes race.
PASTE = br"""
(0,m.useLayoutEffect)(function ceBindPasteFile() {
  const {view} = sM;
  const {dom} = view;
  const pending = new Set();
  let mounted = true;

  async function attach(text) {
    const generation = dN.current;
    const revision = oP.get(eN.T);
    const id = sW.A();
    const slot = ni.X("pending", id);
    const request = new AbortController();
    const operation = nF.M(oP, {id, hostId:iV, onCancel:() => request.abort()});
    pending.add(operation);
    const current = () => mounted && operation.isPending() &&
      dN.current === generation && oP.get(eN.T) === revision && eE.a(oP) === rT;
    try {
      const label = sZ.formatMessage({
        id:"composer.fileAttachment.pastedTextLabel", defaultMessage:"Pasted text.txt"
      });
      eN.l1(oP, [slot]);
      iB(files => [...files, {id, label}]);
      const parts = [];
      for (let i=0;i<text.length;) {
        let end = Math.min(i+262144,text.length);
        if (end<text.length && /[\uD800-\uDBFF]/.test(text[end-1])) end--;
        parts.push(new Blob([text.slice(i,end)]));
        i=end;
        if (i<text.length) await new Promise(resolve=>setTimeout(resolve,0));
        if (!current()) return;
      }
      const response = await fetch("/api/workbench/paste", {
        method:"POST", credentials:"same-origin", redirect:"error",
        headers:{"Content-Type":"text/plain; charset=utf-8"},
        body:new Blob(parts), signal:request.signal
      });
      if (!response.ok) throw Error();
      const {path, name, error} = await response.json();
      if (!current()) return;
      if (error || typeof path !== "string" || !path.startsWith("/") ||
          typeof name !== "string" || !name.endsWith(".txt") ||
          name !== path.slice(path.lastIndexOf("/") + 1)) throw Error();
      const file = {label:name, path, fsPath:path};
      if (!dQ([file], new Map([[file, slot]]))) throw Error();
      operation.succeed();
    } catch {
      if (current()) oP.get(Z.I).danger(sZ.formatMessage({
        id:"composer.fileAttachment.pastedTextError",
        defaultMessage:"Large pasted text could not be attached"
      }), {errorAnalytics:{toastId:"composer.fileAttachment.pastedTextError"}});
    } finally {
      pending.delete(operation);
      operation.fail();
      eN.pQ(oP, [slot]);
      iB(files => files.filter(file => file.id !== id));
      dF.current.delete(id);
    }
  }

  const unbind = window.__ceBindPaste?.(dom, attach);
  for (const text of sM.cePendingText?.splice(0) ?? []) void attach(text);
  return () => {
    mounted = false;
    unbind?.();
    for (const operation of pending) operation.fail();
  };
}, [sM, oP, rT, rP, iV, dN, dF]);
"""


def patch(name: str, original: bytes) -> bytes:
    if name not in ASSETS:
        return original
    if original.count(ANCHOR) != 1 or b"ceBindPasteFile" in original:
        raise ValueError(f"Unexpected composer paste handler in {name}")
    scope = original[original.index(b"nJgF(e,t,n){"):original.index(ANCHOR)]
    for symbol in (
        b'ComposerContent:()=>fB', b'm=n("PsLZ")', b'eF=n("NySd")', b'nF=n("uIyc")',
        b'ni=n("A8Az")', b'sW=n("DD2M")', b'eN=n("TSib")', b'eE=n("Sd8U")', b'Z=n("SGsN")',
        b'oP=r.g(eE.P)', b'sM=nB.a()', b'conversationId:rT,isElectron:rj,isSideChat:rP',
        b'attachmentGenRef:dN,canceledPendingFileAttachmentIdsRef:dF',
        b'addFileDescriptorsAsMentions:dQ', b'setPendingFileAttachments:iB',
        b'executionHostId:iV,intl:sZ', b'dQ([e.file])',
    ):
        if symbol not in scope:
            raise ValueError(f"Missing composer paste dependency in {name}: {symbol!r}")
    return original.replace(ANCHOR, PASTE + ANCHOR, 1)
