// One panel per signed-in workspace. Moving it preserves in-memory files and turns.
export function documentChat({usage,onUsage,onExpire,checkSession}){
  const host=document.getElementById('shared-doc-chat');
  const home=document.getElementById('document-heading');
  const report=document.getElementById('gpu-report');
  let panel,loading,controller,selection=0;

  async function mount(signal){
    const [{mountRag},response]=await Promise.all([
      import('./rag.js'),fetch('/rag',{signal,credentials:'same-origin',mode:'same-origin'})
    ]);
    if(!response.ok)throw Error('Document chat unavailable.');
    const page=new DOMParser().parseFromString(await response.text(),'text/html');
    if(signal.aborted)return;
    if(!page.getElementById('landscape')||page.body.querySelector('script'))throw Error('Unexpected chat page.');
    page.getElementById('login').remove();
    page.getElementById('out').remove();
    const brand=page.querySelector('.brand');
    brand.replaceChildren(brand.querySelector('svg'),'Document chat');
    const surface=document.createElement('div');
    const root=surface.attachShadow({mode:'open'});
    const sheet=document.createElement('link');
    sheet.rel='stylesheet';sheet.href='/rag.css';
    const body=document.createElement('div');
    body.className='embedded';
    for(const child of page.body.children)body.append(document.importNode(child,true));
    root.append(sheet,body);
    panel=mountRag(root,{usage,onUsage,onExpire});
    host.replaceChildren(surface);
    window.addEventListener('pageshow',e=>{if(e.persisted)checkSession();},{signal});
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden)checkSession();
    },{signal});
  }
  function ensure(){
    if(loading)return loading;
    controller=new AbortController();
    const {signal}=controller;
    host.textContent='Opening document chat…';
    loading=mount(signal).catch(()=>{
      if(signal.aborted)return;
      loading=null;controller.abort();
      const retry=document.createElement('button');
      retry.type='button';retry.className='secondary';retry.textContent='Retry document chat';
      retry.onclick=ensure;
      host.replaceChildren('Could not open document chat. ',retry);
    });
    return loading;
  }
  function place(view){
    const gpu=view==='automation'&&location.hash.startsWith('#gpu/');
    if(!gpu&&view!=='documents'){
      if(host.parentElement===report.parentElement)home.after(host);
      return;
    }
    const anchor=gpu?report:home;
    if(anchor.nextElementSibling!==host)anchor.after(host);
    panel?.syncUsage();
    ensure();
  }
  function focus(){
    host.scrollIntoView({block:'center'});
    host.focus({preventScroll:true});
  }
  return {
    place,focus,
    async open(table,title){
      const current=++selection;
      await ensure();
      if(current!==selection)return;
      panel?.showSelection(table,title);
      focus();
    },
    discard(){selection++;panel?.discardSelection();},
    reset(){
      selection++;controller?.abort();panel?.dispose();panel=loading=null;
      host.replaceChildren();home.after(host);
    }
  };
}
