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

const modes = {c,h:c,cpp,hpp:cpp,hxx:cpp,cc:cpp,cxx:cpp,java,cs:csharp,kt:kotlin,kts:kotlin,
  py:python,pyw:python,rs:rust,go,xml,html,htm:html,sh:shell,bash:shell,yml:yaml,yaml,css,
  js:javascript,mjs:javascript,cjs:javascript,jsx:javascript,ts:typescript,tsx:typescript,json};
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
const rich=[formatted,EditorView.lineWrapping,EditorView.editorAttributes.of({class:"ce-rich"})];
window.__ceEditor=({parent,path,doc,initial,readonly,change,save,label})=>{
  const ext=path.split(".").pop().toLowerCase();
  const md=/^(md|markdown|mdown|mkd)$/.test(ext);
  const mode=new Compartment(),lock=new Compartment();
  const access=on=>[EditorState.readOnly.of(on),EditorView.editable.of(!on)];
  let visual=md;
  const view=new EditorView({parent,doc,extensions:[
    md?markdown:Object.hasOwn(modes,ext)?StreamLanguage.define(modes[ext]):[],
    mode.of(md?rich:raw),lock.of(access(readonly)),
    EditorView.contentAttributes.of({"aria-label":label,spellcheck:"false",autocapitalize:"off"}),
    history(),keymap.of([{key:"Mod-s",run(){save();return true;}},...historyKeymap,...defaultKeymap]),
    EditorView.updateListener.of(u=>{if(u.docChanged)change();})
  ]});
  let baseline=initial===undefined?view.state.doc:view.state.toText(initial);
  return {
    md, get visual(){return visual;},
    toggle(){
      const anchor=view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
      visual=!visual;
      view.dispatch({effects:[mode.reconfigure(visual?rich:raw),EditorView.scrollIntoView(anchor,{y:"start",yMargin:0})]});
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
    resume(){view.requestMeasure();},destroy(){view.destroy();}
  };
};
