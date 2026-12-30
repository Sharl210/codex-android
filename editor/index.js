import {EditorState,Compartment} from "@codemirror/state";
import {EditorView,Decoration,ViewPlugin,lineNumbers,keymap,WidgetType} from "@codemirror/view";
import {history,historyKeymap,defaultKeymap} from "@codemirror/commands";
import {StreamLanguage,Language,defineLanguageFacet,syntaxTree,syntaxHighlighting} from "@codemirror/language";
import {classHighlighter} from "@lezer/highlight";
import {parser,GFM} from "@lezer/markdown";
import {c,cpp,java,csharp,kotlin} from "@codemirror/legacy-modes/mode/clike";
import {python} from "@codemirror/legacy-modes/mode/python";
import {javascript,typescript,json} from "@codemirror/legacy-modes/mode/javascript";
import {go} from "@codemirror/legacy-modes/mode/go";
import {rust} from "@codemirror/legacy-modes/mode/rust";
import {xml,html} from "@codemirror/legacy-modes/mode/xml";
import {shell} from "@codemirror/legacy-modes/mode/shell";
import {yaml} from "@codemirror/legacy-modes/mode/yaml";
import {css} from "@codemirror/legacy-modes/mode/css";

const markdown=new Language(defineLanguageFacet(),parser.configure(GFM));
class Bullet extends WidgetType {
  toDOM(){const b=document.createElement("span");b.textContent="•";b.className="ce-bullet";return b;}
}
const bullet=new Bullet();
function decorate(view) {
  const ranges=[],hidden=[],doc=view.state.doc;
  const mark=(from,to,cls)=>{
    if(to>from)ranges.push(Decoration.mark({class:cls}).range(from,to));
  };
  const hide=(from,to,widget)=>{
    if(to>from && doc.lineAt(from).to>=to)
      hidden.push(Decoration.replace({widget}).range(from,to));
  };
  const tree=syntaxTree(view.state);
  for(const visible of view.visibleRanges){
    tree.iterate({...visible,enter(ref){
      const {name,from,to}=ref;
      if(name==="Document"||from===to)return;
      const node=ref.node;
      if(/^ATXHeading|^SetextHeading/.test(name)){
        mark(from,to,"ce-title ce-h"+name.slice(-1));
      }else if(name==="HeaderMark"||name==="QuoteMark"){
        const space=doc.sliceString(to,to+1)===" ";
        hide(from,to+Number(space));
      }else if(name==="ListMark"){
        if(node.parent?.parent?.name==="BulletList")hide(from,to,bullet);
      }else if(name==="StrongEmphasis")mark(from,to,"ce-bold");
      else if(name==="Emphasis")mark(from,to,"ce-italic");
      else if(name==="Strikethrough")mark(from,to,"ce-strike");
      else if(name==="EmphasisMark"||name==="StrikethroughMark"||name==="CodeMark"||name==="CodeInfo")hide(from,to);
      else if(name==="InlineCode"||name==="CodeText")mark(from,to,"ce-inline");
      else if(name==="Blockquote")mark(from,to,"ce-quote");
      else if(name==="Link"||name==="Image"){
        const first=node.getChild("LinkMark"),end=first?.nextSibling;
        const close=node.getChildren("LinkMark")[1];
        if(first && end && close){
          hide(from,first.to);
          mark(first.to,close.from,"ce-link");
          hide(close.from,to);
        }
      }
    }});
  }
  return {decorations:Decoration.set(ranges.concat(hidden),true),hidden:Decoration.set(hidden,true)};
}
const formatted=ViewPlugin.fromClass(class {
  constructor(view){this.render(view);}
  render(view){this.tree=syntaxTree(view.state);Object.assign(this,decorate(view));}
  update(u){if(u.docChanged||u.viewportChanged||this.tree!==syntaxTree(u.state))this.render(u.view);}
},{
  decorations:p=>p.decorations,
  provide:plugin=>EditorView.atomicRanges.of(v=>v.plugin(plugin)?.hidden||Decoration.none)
});
const raw=[lineNumbers(),syntaxHighlighting(classHighlighter)];
const rich=[formatted,EditorView.editorAttributes.of({class:"ce-rich"})];
const languages={
  text:["Plain text"],md:["Markdown"],c:["C",c],cpp:["C++",cpp],cs:["C#",csharp],css:["CSS",css],
  go:["Go",go],html:["HTML",html],java:["Java",java],js:["JavaScript",javascript],json:["JSON",json],
  kt:["Kotlin",kotlin],py:["Python",python],rs:["Rust",rust],sh:["Shell",shell],ts:["TypeScript",typescript],
  xml:["XML",xml],yaml:["YAML",yaml]
};
const aliases={h:"c",cc:"cpp",hpp:"cpp",hxx:"cpp",cxx:"cpp",kts:"kt",pyw:"py",htm:"html",
  bash:"sh",yml:"yaml",mjs:"js",cjs:"js",jsx:"js",tsx:"ts",markdown:"md",mdown:"md",mkd:"md"};
const options=Object.entries(languages).map(([id,[name]])=>({id,name}));
const grammar=id=>id==="md"?markdown:id==="text"?[]:StreamLanguage.define(languages[id][1]);
function detect(path){
  const ext=path.split("/").pop().split(".").pop().toLowerCase();
  return Object.hasOwn(aliases,ext)?aliases[ext]:Object.hasOwn(languages,ext)?ext:"text";
}
window.__ceEditor=({parent,path,doc,initial,readonly,change,save,label,choice="auto"})=>{
  const detected=detect(path);
  const syntax=new Compartment(),mode=new Compartment(),wrap=new Compartment(),lock=new Compartment();
  const access=on=>[EditorState.readOnly.of(on),EditorView.editable.of(!on)];
  let language=choice==="auto"?detected:choice,visual=language==="md",manualWrap=null,zoom=100;
  const wrapped=()=>manualWrap??visual;
  const wrapping=()=>wrapped()?EditorView.lineWrapping:[];
  const view=new EditorView({parent,doc,extensions:[
    syntax.of(grammar(language)),mode.of(visual?rich:raw),wrap.of(wrapping()),lock.of(access(readonly)),
    EditorView.contentAttributes.of({"aria-label":label,spellcheck:"false",autocapitalize:"off"}),
    history(),keymap.of([{key:"Mod-s",run(){save();return true;}},...historyKeymap,...defaultKeymap]),
    EditorView.updateListener.of(u=>{if(u.docChanged)change();})
  ]});
  let baseline=initial===undefined?view.state.doc:view.state.toText(initial);
  function configure(effects){
    const anchor=view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
    view.dispatch({effects:[...effects,wrap.reconfigure(wrapping()),EditorView.scrollIntoView(anchor,{y:"start",yMargin:0})]});
  }
  const scroller=view.scrollDOM;
  function focusPoint(x,y){
    const rect=scroller.getBoundingClientRect();
    const pos=view.posAtCoords({x:x??rect.left+rect.width/2,y:y??rect.top+rect.height/2},false);
    const at=view.coordsAtPos(pos);
    return at&&{pos,x:at.left,y:at.top};
  }
  function scale(value,point){
    const next=Math.max(50,Math.min(400,Math.round(value)));
    if(!Number.isFinite(next)||next===zoom)return;
    zoom=next;
    view.dom.style.setProperty("--ce-text-scale",String(zoom/100));
    view.requestMeasure({key:scroller,read(){
      if(point&&point.pos<=view.state.doc.length)return view.coordsAtPos(point.pos);
    },write(at){
      if(!at)return;
      scroller.scrollTop+=at.top-point.y;
      if(!wrapped())scroller.scrollLeft+=at.left-point.x;
    }});
  }
  let pinch,frame;
  const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  function gesture(e){
    if(e.touches.length!==2){
      if(pinch){cancelAnimationFrame(frame);scale(pinch.next,pinch.point);pinch=null;}
      return;
    }
    if(e.cancelable)e.preventDefault();
    e.stopPropagation();
    const [a,b]=e.touches;
    if(!pinch){
      pinch={start:zoom,next:zoom,span:Math.max(1,distance(a,b)),
        point:focusPoint((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2)};
    }else{
      pinch.next=pinch.start*distance(a,b)/pinch.span;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>scale(pinch.next,pinch.point));
    }
  }
  const listeners=new AbortController();
  for(const event of ["touchstart","touchmove","touchend","touchcancel"])
    view.dom.addEventListener(event,gesture,{capture:true,passive:false,signal:listeners.signal});
  return {
    options,detected,get choice(){return choice;},get md(){return language==="md";},
    get visual(){return visual;},get wrap(){return wrapped();},get zoom(){return zoom;},
    setZoom(value){scale(value,focusPoint());},
    setWrap(on){manualWrap=on;configure([]);},
    setLanguage(id){
      if(id!=="auto"&&!Object.hasOwn(languages,id))return;
      choice=id;
      const next=id==="auto"?detected:id;
      if(language===next)return;
      language=next;
      visual=language==="md";
      configure([syntax.reconfigure(grammar(language)),mode.reconfigure(visual?rich:raw)]);
    },
    toggle(){
      if(language!=="md")return;
      visual=!visual;
      configure([mode.reconfigure(visual?rich:raw)]);
    },
    get value(){return view.state.doc.toString();},
    get doc(){return view.state.doc;},
    get dirty(){return !view.state.doc.eq(baseline);},
    saved(){baseline=view.state.doc;},
    set readOnly(value){view.dispatch({effects:lock.reconfigure(access(value))});},
    goto(n){
      if(n>view.state.doc.lines)return;
      const line=view.state.doc.line(n);
      view.dispatch({selection:{anchor:line.from,head:line.to},effects:EditorView.scrollIntoView(line.from,{y:"center"})});
    },
    resume(){view.requestMeasure();},destroy(){listeners.abort();cancelAnimationFrame(frame);view.destroy();}
  };
};
Object.assign(window.__ceEditor,{options,detect});
