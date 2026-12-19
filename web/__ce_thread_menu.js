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

  const paths = {
    pin:"M8 3h8v3l-1 1v4l3 4H6l3-4V7L8 6z M12 15v6",
    edit:"m4 16 12-12 4 4-12 12H4z M13 7l4 4",
    share:"M4 13v7h16v-7 M12 15V3m-5 5 5-5 5 5",
    copy:"M8 8h12v13H8z M4 16V3h12",
    eye:"M2 12Q12-3 22 12 12 27 2 12z M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
    folder:"M20 10V7H11L9 4H3v15h8 M13 15h8m-3-3 3 3-3 3",
    section:"M3 6h1m4 0h13 M3 12h1m4 0h13 M3 18h1m4 0h13",
    fork:"M4 6h2c6 0 6 12 12 12h2m-3-3 3 3-3 3 M4 18h2q3 0 4-3m4-6q1-3 4-3h2m-3-3 3 3-3 3",
    pane:"M13 20H3V5h18v7 M3 9h18 M18 14v8m-4-4h8",
    archive:"M3 4h18v5H3z M5 9v11h14V9 M10 13h4",
    trash:"M3 6h18M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7",
    back:"M20 12H4l7-7m-7 7 7 7"
  };

  window.__ceCreateChatActions = function (host) {
    const tr = (zh,en) => host.locale === "zh" ? zh : en;
    const key = "ce:thread-groups";
    let meta = {};
    try { meta = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch {}
    const info = id => meta[id] || {};
    function store(id, fields) {
      const next = {...meta};
      if (fields) next[id] = {...info(id), ...fields};
      else delete next[id];
      localStorage.setItem(key,JSON.stringify(next));
      meta = next;
      host.render();
    }
    const groups = () => [...new Set(Object.values(meta).map(m=>m.section).filter(Boolean))];
    let active, ticket = 0;
    function close() {
      ticket++;
      if (!active) return false;
      active.close();
      active.remove();
      active = null;
      return true;
    }
    window.__ceCloseThreadActions = close;

    async function transcript(entry) {
      let cursor = null;
      const seen = new Set(), parts = [entry.title];
      do {
        if (seen.has(cursor)) throw Error();
        seen.add(cursor);
        const page = await host.rpc("thread/turns/list",{
          threadId:entry.id,cursor,limit:20,sortDirection:"asc",itemsView:"full",deferImages:true
        });
        for (const turn of page.data) {
          if (!turn.items || turn.itemsPagination?.metadataItemIds?.length) throw Error();
          for (const item of turn.items) {
            if (item.type === "userMessage") {
              const text = item.content.filter(c=>c.type==="text").map(c=>c.text).join("\n");
              if (text) parts.push(tr("我","Me")+"\n"+text);
            } else if (item.type === "agentMessage" && item.text) parts.push("Codex\n"+item.text);
          }
        }
        cursor = page.nextCursor;
      } while (cursor);
      if (parts.length === 1) throw Error();
      return parts.join("\n\n");
    }

    async function show(id, anchor, point, known) {
      if (!UUID.test(id)) return;
      close();
      const current = ticket;
      const rect = anchor.getBoundingClientRect();
      const dialog = document.createElement("dialog");
      dialog.className = "ce-wb ce-chat-actions";
      dialog.setAttribute("role","dialog");
      dialog.setAttribute("aria-label",tr("对话操作","Chat actions"));
      document.body.append(dialog);
      active = dialog;
      dialog.oncancel = e => { e.preventDefault(); close(); };
      dialog.onclick = e => {
        const b = dialog.getBoundingClientRect();
        if (e.target === dialog && (e.clientX < b.left || e.clientX > b.right ||
            e.clientY < b.top || e.clientY > b.bottom)) close();
      };
      const fit = () => {
        const {width,height} = dialog.getBoundingClientRect();
        dialog.style.left = Math.max(8,Math.min(innerWidth-width-8,(point?.x ?? rect.right)-width*.65))+"px";
        dialog.style.top = Math.max(8,Math.min(innerHeight-height-8,point?.y ?? rect.bottom))+"px";
        dialog.scrollTop = 0;
      };
      const row = (glyph, label, action, more = false) => {
        const button = document.createElement("button");
        button.type = "button";
        const icon = document.createElementNS("http://www.w3.org/2000/svg","svg");
        icon.setAttribute("viewBox","0 0 24 24");
        const path = document.createElementNS(icon.namespaceURI,"path");
        path.setAttribute("d",paths[glyph]);
        icon.append(path);
        button.append(icon,document.createTextNode(label));
        if (more) button.classList.add("ce-more");
        if (glyph === "trash") button.classList.add("ce-danger");
        button.onclick = async () => {
          if (dialog.inert || active !== dialog) return;
          try {
            if (!more) close();
            await action();
          } catch (error) { host.fail(error); }
        };
        dialog.append(button);
      };
      const divider = () => dialog.append(document.createElement("hr"));
      dialog.textContent = tr("正在读取对话…","Loading chat…");
      dialog.showModal();
      fit();
      let entry;
      try { entry = known || await host.session(id); }
      catch (e) { if (current === ticket) { close(); host.fail(e); } return; }
      if (current !== ticket) return;
      if (entry.id !== id) { close(); host.fail(); return; }
      const choice = (title,build) => {
        dialog.replaceChildren();
        row("back",title,main,true);
        divider();
        build();
        fit();
      };
      const copy = async value => {
        await navigator.clipboard.writeText(value);
        host.notify(tr("已复制","Copied"));
      };
      const remove = async permanent => {
        const message = permanent ? tr("永久删除此对话？此操作无法撤销。","Permanently delete this chat? This cannot be undone.")
          : tr("归档此对话？","Archive this chat?");
        if (!confirm(message+"\n\n"+entry.title)) return;
        await host.remove(id,permanent);
        store(id,null);
      };
      const moveSection = name => store(id,{section:name,project:null});
      function main() {
        dialog.replaceChildren();
        row("pin",entry.pinned ? host.unpin : host.pin,()=>host.changePin(id,!entry.pinned));
        row("edit",tr("重命名","Rename"),()=>host.rename(entry));
        row("share",tr("分享","Share"),async()=>{
          if (!host.share(entry.title,await transcript(entry))) throw Error();
        });
        row("copy",tr("复制","Copy"),()=>choice(tr("复制","Copy"),()=>{
          row("copy",tr("对话内容","Chat text"),async()=>copy(await transcript(entry)));
          row("copy",tr("标题","Title"),()=>copy(entry.title));
          row("copy",tr("对话 ID","Chat ID"),()=>copy(id));
          if (entry.workspace) row("folder",tr("工作目录","Working directory"),()=>copy(entry.workspace));
        }),true);
        divider();
        row("eye",info(id).unread ? tr("标记为已读","Mark as read") : tr("标记为未读","Mark as unread"),
          ()=>store(id,{unread:!info(id).unread}));
        row("folder",tr("移至项目","Move to project"),()=>choice(tr("侧栏项目","Sidebar project"),()=>{
          row("back",tr("原始位置","Original location"),()=>moveSection(null));
          for (const p of host.projects()) row("folder",p.name || p.path,
            ()=>store(id,{project:p.path,section:null}));
        }),true);
        row("section",tr("移至分区","Move to section"),()=>choice(tr("分区","Sections"),()=>{
          row("section",tr("新建分区","New section"),()=>{
            const name = prompt(tr("分区名称","Section name"))?.trim();
            if (name) moveSection(name);
          });
          for (const name of groups()) row("section",name,()=>moveSection(name));
          if (info(id).section) row("back",tr("移出分区","Remove from section"),()=>moveSection(null));
        }),true);
        divider();
        row("fork",tr("分叉","Fork"),()=>host.fork(entry));
        row("pane",tr("在新窗口中打开","Open in new window"),()=>host.newWindow(id));
        divider();
        row("archive",tr("归档","Archive"),()=>remove(false));
        row("trash",tr("删除","Delete"),()=>remove(true));
        fit();
      }
      main();
    }

    function bind(line,entry) {
      line.classList.add("ce-thread");
      line.classList.toggle("ce-unread",!!info(entry.id).unread);
      let timer, point, held = false;
      function cancel() { clearTimeout(timer); point = null; }
      function open() {
        if (held || !line.isConnected) return;
        held = true;
        show(entry.id,line,point,entry);
        cancel();
      }
      line.addEventListener("pointerdown",e=>{
        cancel();
        if (!e.isPrimary || e.button !== 0) return;
        held = false;
        point = {x:e.clientX,y:e.clientY};
        timer = setTimeout(open,460);
      });
      line.addEventListener("pointermove",e=>{
        if (point && Math.hypot(point.x-e.clientX,point.y-e.clientY)>9) cancel();
      });
      for (const name of ["pointerup","pointercancel","pointerleave"]) line.addEventListener(name,cancel);
      line.addEventListener("contextmenu",e=>{
        e.preventDefault();
        if (point || e.pointerType !== "touch") open();
      });
      line.addEventListener("click",e=>{
        if (held && e.detail !== 0) { e.preventDefault(); e.stopImmediatePropagation(); }
      },true);
      line.addEventListener("keydown",e=>{
        if (e.key==="ContextMenu" || (e.shiftKey && e.key==="F10")) {
          e.preventDefault(); held=false; open();
        }
      });
    }
    document.addEventListener("click",e=>{
      const trigger = e.target.closest("[data-ce-thread-menu]");
      if (!trigger || !UUID.test(trigger.dataset.ceThreadMenu)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      show(trigger.dataset.ceThreadMenu,trigger);
    },true);
    return {bind,show,info,groups,read(id) { if (info(id).unread) store(id,{unread:false}); }};
  };
})();
