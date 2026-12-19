"""Expose the pinned webview's controlled model picker to a task form."""

ASSET = "assets/async/575697.1bb949a677.js"
EXPORT = b'AKdv(e,t,n){n.d(t,{M:()=>e2});'
SCOPE = b'var r=n("Kkz8"),i=n("tB0X"),a=n("zFPc"),o=n("RqCy"),l=n("iRMi"),s=n("QBk8"),d=n("mF7k"),c=n("fo2r"),u=n("vGdt"),p=n("dfum"),h=n("AMYo"),f=n("PsLZ"),g=n("vuOj"),m=n("Wm8S"),v=n("tUnq"),y=n("q7pe"),b=n("StMt"),_=n("E8Sp"),w=n("Biv6"),I=n("TDcV"),S=n("Ietk"),k=n("CLax"),x=n("SPnB"),C=n("FHB0"),A=n("o7Xo"),E=n("iniR"),T=n("CPwi"),P=n("ZY6E");'
ROUTE = b'children:[eS,ek]}),eC[56]'
ROUTE_PATCH = b'children:[eS,ek,(0,r.jsx)(CeTaskPortal,{})]}),eC[56]'

# The router stays mounted even on the conversation list without a composer.
ROUTER_BRIDGE = b"""
class CeTaskBoundary extends f.Component {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? (0,r.jsx)("button",{
    type:"button", className:"cea-soft", onClick:this.props.request.restart, children:this.props.request.retry
  }) : this.props.children; }
}
function CeTaskPortal() {
  const [request, set] = f.useState(null);
  f.useLayoutEffect(() => {
    const sync = () => set(window.__ceTaskPicker || null);
    window.addEventListener("ce-task-picker", sync);
    sync();
    return () => window.removeEventListener("ce-task-picker", sync);
  }, []);
  if (!request?.slot.isConnected) return null;
  const Picker = n("AKdv").CeTaskPicker;
  return g.createPortal((0,r.jsx)(CeTaskBoundary, {request,
    children:(0,r.jsx)(f.Suspense, {fallback:request.loading,
      children:(0,r.jsx)(Picker,{request})})
  },request.key), request.slot);
}
"""

# U.i and ek.Y are the composer's picker and catalog. Do not call the composer
# preference setters: task changes live only in the draft until it is saved.
PICKER = br"""
function CeTaskPicker({request:q}) {
  const [choice, setChoice] = y.useState(q.choice);
  const [open, setOpen] = y.useState(false);
  const [view, setView] = y.useState("advanced");
  const anchor = y.useRef(null), content = y.useRef(null);
  const [target, setTarget] = y.useState(q.target);
  const intl = b.w();
  const effortLabels = d.L(a.W(eV.x, "default"));
  const supported = d.L(a.L(eA.p));
  const {data, status, refetch} = ek.Y({
    hostId:"local", conversationId:target || null,
    additionalAvailableModels:new Set(choice.model ? [choice.model] : []),
    enabledReasoningEfforts:v._.options.filter(level => level !== "persistent" || supported.has(level))
  });
  const {serviceTierAccess:access, isLoading} = ey.B({hostId:"local"});
  y.useLayoutEffect(() => {
    q.setTarget = setTarget;
    setTarget(q.target);
    q.ready();
    return () => { delete q.setTarget; };
  },[q]);
  y.useLayoutEffect(() => {
    q.closeMenu = open ? () => setOpen(false) : null;
    return () => { q.closeMenu = null; };
  },[open,q]);
  const models = data?.models ?? [];
  const visible = models.filter(m => !m.hidden || m.model === choice.model);
  const options = visible.map(model => ({model, disabledReason:model.disabledByAdmin ? {id:'cea.adminUnavailable',defaultMessage:'Disabled by your administrator'} : null}));
  const active = visible.find(m => m.model === (choice.model || data?.defaultModel?.model) && !m.disabledByAdmin)
    ?? (!choice.model ? visible.find(m => m.isDefault && !m.disabledByAdmin) : null);
  const speeds = model => ej.H(model).filter(s =>
    s.value == null || (s.iconKind === "fast" && _.u(s.value, access)));
  const tiers = speeds(active);
  const fast = tiers.find(s => s.iconKind === "fast");
  const tier = choice.serviceTier === "fast" ? fast?.value : null;
  const update = next => {
    setChoice(next);
    q.commit(next);
  };
  const select = (model, effort) => {
    const item = options.find(m => m.model.model === model && !m.disabledReason)?.model;
    if (!item) return;
    const serviceTier = choice.serviceTier === "fast" && !speeds(item).some(s => s.iconKind === "fast")
      ? "default" : choice.serviceTier || "default";
    update({model, effort:effort || item.defaultReasoningEffort || "", serviceTier});
  };
  const speed = value => {
    if (value == null || active) update({...choice, serviceTier:value == null ? "default" : "fast"});
  };
  const label = [active?.displayName || choice.model || q.defaultLabel,
    effortLabels[choice.effort] ? intl.formatMessage(effortLabels[choice.effort]) : choice.effort,
    choice.serviceTier === "fast" ? "Fast" : choice.serviceTier === "default" ? q.standard : null
  ].filter(Boolean).join(" \u00b7 ");
  const jsx = r.jsx;
  if (!visible.length) return status === "pending" ? q.loading :
    jsx("button",{type:"button",className:"cea-soft",onClick:()=>refetch(),children:q.retry});
  const power = eG.C(visible.filter(m => !m.disabledByAdmin),{stripGptPrefix:true})
    .filter(p => supported.has(p.reasoningEffort) || p.reasoningEffort === choice.effort);
  const picker = jsx(U.i, {
    portalContainer:q.popup, align:"start", triggerRef:anchor, contentRef:content,
    menuView:view, onToggleMenuView:setView, open, onOpenChange:setOpen,
    models, modelOptions:options, isTeamCatalog:data.isTeamCatalog,
    model:choice.model || "", selectedLabel:label, reasoningEffort:choice.effort || null,
    selectionMode:choice.model ? "model" : "default", powerSelections:power,
    onSelectDefault:()=>update({model:"",effort:"",serviceTier:""}),
    canSelectDefault:()=>true, defaultOptionIndex:0,
    onSelectModel:select,
    onSelectComplete:()=>setOpen(false), selectedServiceTier:tier,
    serviceTierOptions:tiers, serviceTierOptionsLoading:isLoading, onSelectServiceTier:speed,
    triggerButton:jsx("button",{type:"button",ref:anchor,className:"cea-model-button",
      "aria-expanded":open, "aria-haspopup":"menu",children:jsx("span",{children:label})})
  });
  return (0,r.jsxs)(r.Fragment,{children:[picker,
    fast || choice.serviceTier === "fast" ? jsx("button",{
      type:"button",role:"switch","aria-checked":choice.serviceTier === "fast",
      disabled:isLoading, onClick:()=>speed(tier != null || !fast ? null : fast.value),
      className:"cea-toggle",children:!fast && !isLoading ? q.unavailable : q.fast
    }) : null
  ]});
}
"""


def patch(original):
    for marker in (EXPORT, b'U=n("uR3p")', b'ek=n("j44z")', b'eG=n("TWUU")',
                   b'ej=n("l2g8")', b'ey=n("ipV4")', b'function e2({serviceTierDefaults:'):
        if marker not in original:
            raise ValueError(f"Missing task model picker dependency {marker}")
    if original.count(EXPORT) != 1:
        raise ValueError("Unexpected composer module count")
    return original.replace(EXPORT, EXPORT[:-3] + b',CeTaskPicker:()=>CeTaskPicker});' + PICKER, 1)
