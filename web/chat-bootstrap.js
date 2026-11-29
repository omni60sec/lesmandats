'use strict';
// Navigation remains lightweight: load the assistant only after an explicit opening.
(()=>{
 const $=selector=>document.querySelector(selector),panel=$('#chat-panel'),question=$('#ask-question'),status=$('#ask-status'),retry=$('#chat-load-retry');
 let api=null,loading=null,attempt=0,intentVersion=0,pendingIntent=null;
 function showPanel(){panel.hidden=false;$('#chat-launcher').setAttribute('aria-expanded','true');question.focus()}
 function closePanel(){intentVersion++;pendingIntent=null;if(api)api.closeChat();else{panel.hidden=true;$('#chat-launcher').setAttribute('aria-expanded','false');$('#chat-launcher').focus()}}
 function loadAssistant(){
  if(api)return Promise.resolve(api);
  if(!loading){const path='./assets/rag.js'+(attempt?'?retry='+attempt:'');const pending=import(path);
   loading=pending.then(module=>{if(typeof module.openChat!=='function'||typeof module.closeChat!=='function')throw Error('Module de discussion incomplet');api=module;return module}).catch(error=>{loading=null;attempt++;throw error});
  }return loading;
 }
 async function openPanel(initialQuestion){
  const version=++intentVersion;
  pendingIntent={version,mandateId:window.clairMandateId||'',question:typeof initialQuestion==='string'?initialQuestion.slice(0,1000):null};
  if(pendingIntent.question!==null)question.value=pendingIntent.question;
  showPanel();retry.hidden=true;
  if(!api){status.textContent='Ouverture de l’assistant…';$('#ask-search').disabled=true;$('#ask-generate').hidden=true;$('#ask-stop').hidden=true}
  try{const module=await loadAssistant();if(version!==intentVersion||panel.hidden)return;pendingIntent=null;await module.openChat();}
  catch(error){if(version!==intentVersion||panel.hidden)return;status.textContent='L’assistant n’a pas pu être chargé. Votre question est conservée ; réessayez.';retry.hidden=false;$('#ask-search').disabled=true;console.warn('Clair assistant loading:',error)}
 }
 $('#chat-launcher').onclick=()=>panel.hidden?openPanel():closePanel();
 $('#ask-open').onclick=()=>openPanel();$('#chat-close').onclick=closePanel;retry.onclick=()=>openPanel();
 panel.addEventListener('keydown',event=>{if(event.key==='Escape'){closePanel();event.stopPropagation()}});
 window.addEventListener('clair:ask',event=>openPanel(event.detail?.question));
 window.addEventListener('clair:data',()=>{if(pendingIntent?.question&&pendingIntent.mandateId!==window.clairMandateId){if(question.value===pendingIntent.question)question.value='';pendingIntent.question=null;pendingIntent.mandateId=window.clairMandateId||''}});
 $('#ask-form').addEventListener('submit',event=>{if(!api){event.preventDefault();openPanel()}});
})();
