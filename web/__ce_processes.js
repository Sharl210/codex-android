(() => {
  "use strict";
  window.__ceProcesses = (host,api,zh) => {
    if (host.querySelector("#ce-processes")) return;
    const tr=(a,b)=>zh?a:b;
    function node(parent,tag,text,style) {
      const view=document.createElement(tag);
      if(text) view.textContent=text;
      if(style) view.style.cssText=style;
      parent.append(view);
      return view;
    }
    const panel=node(host,"details",null,"border-block:1px solid #8883;margin-block:16px;padding:12px 0;line-height:1.6;font-size:14px");
    panel.id="ce-processes";
    node(panel,"summary",tr("运行状态 · 进程与内存","Runtime · Processes and memory"),"font-weight:500;cursor:pointer");
    const bar=node(panel,"div",null,"display:flex;flex-wrap:wrap;gap:8px;padding-block:12px;align-items:center");
    const button=(title,fn)=>{
      const b=node(bar,"button",title);
      b.className="ce-btn";b.type="button";b.onclick=fn;return b;
    };
    const refresh=button(tr("刷新","Refresh"),sample);
    const copy=button(tr("复制报告","Copy report"),async()=>{
      try {await navigator.clipboard.writeText(JSON.stringify(data,null,2));copy.textContent=tr("已复制","Copied");}
      catch {copy.textContent=tr("复制失败","Copy failed");}
    });
    button(tr("释放空闲会话","Release idle chats"),async()=>{
      const release=window.parent.__ceIdleThreads;
      try {
        const ids=await release();
        if(!ids.length){status.textContent=tr("没有可安全释放的会话","No idle chats available");return;}
        const sessions=await api("/api/workbench/sessions?all=1");
        const list=sessions.sessions.filter(x=>ids.includes(x.id)).map(x=>x.title+" · "+x.workspace.split("/").pop());
        if(!list.length||!confirm(tr("释放以下已保存且空闲的会话连接？","Release connections to these saved, idle chats?")+"\n"+list.join("\n")))return;
        const stopped=await release(ids);
        status.textContent=tr("已释放连接 ","Released connections ")+stopped.length;
      } catch {status.textContent=tr("无法确认空闲状态，已保留会话","Could not verify idle state");}
    });
    const auto=node(bar,"label");
    const check=node(auto,"input");
    check.type="checkbox";
    node(auto,"span",tr("每分钟","Every minute"));
    const status=node(panel,"div",null,"font-size:12px;opacity:.75");
    const list=node(panel,"div",null,"overflow-wrap:anywhere;font-variant-numeric:tabular-nums");
    const unknown=tr("未知","Unknown");
    const time=v=>v?new Date(v).toLocaleTimeString():unknown;
    const size=n=>n==null?"—":(n/1024).toFixed(1);
    const sum=(rows,key)=>rows.reduce((s,p)=>s+(p[key]||0),0);
    const desc="font-size:12px;opacity:.8;padding-block:4px";
    function group(name,rows,open) {
      const item=node(list,"details");
      item.dataset.name=name;
      item.open=open.has(name);
      const head=node(item,"summary",null,"cursor:pointer;padding-block:10px;border-top:1px solid #8883");
      node(head,"span",name+" × "+rows.length);
      const stats=["pss","swap","dirty","rss"].map(k=>rows.some(r=>r[k]!=null)?size(sum(rows,k))+(rows.some(r=>r[k]==null)?"+":""):"—");
      node(head,"div","PSS "+stats[0]+" · SwapPss "+stats[1]+" · Dirty "+stats[2]+" · RSS "+stats[3],desc);
      for (const row of rows) {
        const p=node(item,"div",null,"padding:8px 0 8px 12px;border-inline-start:2px solid #8884;margin:8px 0");
        node(p,"div","PID "+row.pid+" ← "+row.ppid+" · "+time(row.at)+(row.age!=null?" · "+Math.floor(row.age/60e3)+" min":""));
        node(p,"div",["PSS "+size(row.pss),"SwapPss "+size(row.swap),"Private Dirty "+size(row.dirty),"RSS "+size(row.rss)].join(" · "),desc);
        node(p,"div",[row.version,row.project,row.thread||tr("归属未知","Unknown owner"),row.last&&time(row.last)].filter(Boolean).join(" · "),desc);
      }
    }
    function render() {
      const open=new Set([...list.querySelectorAll("details[open]")].map(x=>x.dataset.name));
      const {now,rows,added,gone,services}=data;
      list.replaceChildren();
      const byService=new Map();
      for(const row of rows) {
        if(!byService.has(row.service))byService.set(row.service,[]);
        byService.get(row.service).push(row);
      }
      status.textContent=tr("本应用可读进程","Visible app processes")+" · "+time(now)+" · MiB"+
        (added?" · +"+added.length+" / −"+gone.length:"")+
        (rows.some(r=>r.pss==null)?tr(" · + 表示部分不可读"," · + partial data"):"");
      group(tr("全部","All"),rows,open);
      if(services.length) {
        const item=node(list,"details");
        item.dataset.name="tools";
        item.open=open.has("tools");
        node(item,"summary",tr("工具调用","Tool calls"),"padding-block:10px");
        for(const row of services) node(item,"div",[row.service,row.project,row.thread||unknown,
          row.active?tr("调用中","Active"):tr("空闲","Idle"),"×"+row.total,time(row.last)].filter(Boolean).join(" · "),desc);
      }
      const tree=node(list,"details");
      tree.dataset.name="tree";
      tree.open=open.has("tree");
      node(tree,"summary",tr("父子进程","Process tree"),"padding-block:10px");
      const ids=new Set(rows.map(p=>p.pid)),visited=new Set();
      function draw(p,depth) {
        if(visited.has(p.pid))return;
        visited.add(p.pid);
        node(tree,"div",p.pid+"  "+p.service,desc+";padding-inline-start:"+depth*10+"px");
        rows.filter(c=>c.ppid===p.pid).forEach(c=>draw(c,depth+1));
      }
      rows.filter(p=>!ids.has(p.ppid)).forEach(p=>draw(p,0));
      for(const [name,items] of [...byService].sort((a,b)=>sum(b[1],"pss")-sum(a[1],"pss")))group(name,items,open);
    }
    let data,timer;
    async function sample() {
      clearTimeout(timer);
      if(!panel.isConnected||!panel.open||document.hidden||refresh.disabled)return;
      refresh.disabled=true;
      try {
        data=await api("/api/workbench/processes");
        render();
        copy.disabled=false;
        copy.textContent=tr("复制报告","Copy report");
      } catch {status.textContent=tr("采样失败，点刷新重试","Sampling failed. Try again.");}
      finally {
        refresh.disabled=false;
        if(check.checked&&panel.open&&panel.isConnected&&!document.hidden)timer=setTimeout(sample,60000);
      }
    }
    check.onchange=()=>check.checked?sample():clearTimeout(timer);
    copy.disabled=true;
    panel.ontoggle=sample;
    const onChange=()=>{if(!panel.isConnected) document.removeEventListener("visibilitychange",onChange);
      else if(check.checked||!data)sample();};
    document.addEventListener("visibilitychange",onChange);
  };
})();
