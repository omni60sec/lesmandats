'use strict';
const $=selector=>document.querySelector(selector);
const state={catalog:null,mandate:null,schema:null,revision:null,token:null,table:'mesures',page:1,rows:[],total:0,queue:[],form:null,preview:null,pendingFiles:false,stale:false,busy:false,request:0};
const labels={add:'Ajout',update:'Modification',delete:'Suppression',rename:'Renommage'};
const mandateTypes=[{id:'presidentiel',label:'Mandat présidentiel',group:'Mandats présidentiels'},{id:'municipal',label:'Mandat municipal',group:'Mandats municipaux'},{id:'autre',label:'Autre mandat',group:'Autres mandats'},{id:'',label:'Type non renseigné',group:'Type non renseigné'}];
const mandateType=metadata=>mandateTypes.find(type=>type.id===metadata?.type)||mandateTypes.at(-1);
const mandateCountry=metadata=>state.catalog?.countries?.find(country=>country.id===metadata?.country);
const showCountries=()=>state.catalog?.countries?.length>1;
const symbols={mesures:'▤',bilans:'◷',preuves:'◇',citations:'❞',sources:'▱',methode:'⊙',thematiques:'⊞'};
const descriptions={mesures:'Les engagements, leur formulation et leurs repères.',bilans:'Les constats, verdicts, justifications et limites.',preuves:'Les faits établis et leurs liens avec les mesures et les sources.',citations:'Les passages exacts conservés avec leurs références.',sources:'Les documents et leurs informations de provenance.',methode:'Les conventions qui accompagnent la lecture des données.',thematiques:'Les associations entre les mesures et leurs thématiques.'};
const normal=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const valueOf=value=>value==null?'':String(value);
const el=(tag,className,content)=>{const element=document.createElement(tag);if(className)element.className=className;if(content!==undefined)element.textContent=content;return element};
const button=(label,className,action)=>{const b=el('button',className,label);b.type='button';b.onclick=action;return b};
const meta=table=>state.schema?.tables[table];
const keyFields=table=>meta(table).key.split('|');
const rowKey=(table,row)=>keyFields(table).map(key=>valueOf(row[key])).join('|');
const fields=table=>meta(table).fields;
const titleOf=(table,row)=>valueOf(row.Mesure||row.Titre||row['Fait établi']||row['Citation exacte']||row.Justification||row.Convention||row.Thématique||row.Rubrique||rowKey(table,row));
const brief=(text,limit=180)=>text.length>limit?text.slice(0,limit-1)+'…':text;
function showMessage(target,message,type='info'){const node=$(target);node.textContent=message;node.className='notice'+(type==='info'?'':' '+type);node.hidden=!message;node.setAttribute('role',type==='error'?'alert':'status')}
function clearMessage(target){$(target).hidden=true;$(target).textContent=''}
function markStale(){state.stale=true;state.preview=null;$('#stale-banner').hidden=false;$('#apply-preview').disabled=true;updateQueue()}
async function api(path,{method='GET',body}={}){
 const url=new URL(path,location.origin);if(url.pathname!=='/api/mandats'&&state.mandate)url.searchParams.set('mandat',state.mandate);
 const headers={Accept:'application/json'};if(method!=='GET'){headers['X-Clair-Token']=state.token;headers['Content-Type']='application/json'}
 const response=await fetch(url.pathname+url.search,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 let result;try{result=await response.json()}catch{throw Error('Le serveur local n’a pas répondu comme prévu. Vérifiez qu’il est toujours ouvert.')}
 if(!response.ok){if(result.code==='stale_revision')markStale();else if(result.code==='preview_expired'){state.preview=null;$('#apply-preview').disabled=true;}const error=Error(result.error||'Cette opération n’a pas abouti.');error.status=response.status;error.code=result.code;throw error}
 return result;
}
function setBusy(busy,message=''){state.busy=busy;$('#add-row').disabled=busy||!state.schema;$('#search').disabled=busy||!state.schema;$('#preview-open').disabled=busy||state.stale;$('#files-preview').disabled=busy||state.stale;$('#queue-preview').disabled=busy||state.stale;$('#apply-preview').disabled=busy||state.stale||!state.preview;$('#mandate-select').disabled=busy||!state.catalog?.mandats.length;$('#mandate-search').disabled=busy||!state.catalog?.mandats.length;$('#mandate-new').disabled=busy||!state.catalog||Boolean(state.catalog.legacy);$('#mandate-create').disabled=busy;for(const input of $('#mandate-form').querySelectorAll('input,textarea,select'))input.disabled=busy;$('#refresh').disabled=busy;$('#queue-open').disabled=busy;$('#stage-row').disabled=busy;$('#delete-row').disabled=busy;$('#delete-confirm').disabled=busy;$('#clear-queue').disabled=busy||!state.queue.length;$('#preview-retry').disabled=busy;document.querySelector('[data-close="preview-dialog"]').disabled=busy;$('#list-state').textContent=message}
async function start(){
 try{setBusy(true,'Connexion…');await loadCatalog();if(!state.mandate&&!state.catalog.legacy){state.schema=null;$('#tables').replaceChildren();$('#table-title').textContent='Votre atelier';$('#table-description').textContent='Créez un premier mandat pour commencer.';$('#rows').replaceChildren(empty('Aucun mandat pour le moment','Créez un mandat, puis ajoutez sa première mesure.'));return}const result=await api('/api/state');state.schema=result;state.pendingFiles=Boolean(result.sync_required);$('#files-pending').hidden=!state.pendingFiles;$('#export-csv').setAttribute('aria-disabled',String(state.pendingFiles));$('#list-heading').textContent=state.pendingFiles?'Les éléments à vérifier':'Les éléments enregistrés';state.revision=result.revision;state.token=result.token;state.stale=false;$('#stale-banner').hidden=true;
  if(!meta(state.table))state.table=Object.keys(result.tables)[0];$('#environment').textContent=result.demo?'Démo locale':'Local';$('#environment').classList.toggle('demo',Boolean(result.demo));$('#local-note').textContent=result.demo?'Mode démo : vous travaillez dans une copie temporaire. Les fichiers du dépôt et le site publié restent inchangés.':'Les changements sont enregistrés dans les fichiers locaux. La publication sur le site reste une étape séparée.';
  $('#revision-label').textContent='Version locale · '+result.revision.slice(0,10);if(result.pending_input_error)showMessage('#global-message',result.pending_input_error,'warning');renderTables();updateQueue();await loadRows();
 }catch(error){state.schema=null;$('#tables').replaceChildren();showMessage('#global-message',error.message,'error');if(error.code==='unknown_mandat'){state.preview=null;state.pendingFiles=false;$('#files-pending').hidden=true;$('#table-title').textContent='Mandat introuvable';$('#table-description').textContent='Choisissez un mandat valide dans le sélecteur ci-dessus.';$('#rows').replaceChildren(empty('Aucune donnée sélectionnée','Aucun autre mandat n’a été ouvert. Choisissez explicitement le mandat à éditer.'))}else $('#rows').replaceChildren(empty('Le serveur local est indisponible','Gardez le terminal de l’éditeur ouvert, puis cliquez sur Actualiser.'))}
 finally{setBusy(false)}
}
function currentMandate(){return state.catalog?.mandats.find(m=>m.id===state.mandate)}
async function loadCatalog(){
 const catalog=await api('/api/mandats');state.catalog=catalog;state.token=catalog.token;
 const url=new URL(location.href),provided=state.mandate!==null||url.searchParams.has('mandat');
 const requested=state.mandate!==null?state.mandate:url.searchParams.get('mandat');
 state.mandate=provided?requested:catalog.legacy?null:catalog.defaultMandat||catalog.mandats[0]?.id||null;
 renderMandates();
 if(provided&&!currentMandate()){const error=Error('Le mandat « '+(requested||'identifiant vide')+' » est introuvable. Choisissez un mandat valide dans le sélecteur.');error.code='unknown_mandat';throw error}
}
function renderMandates(){
 const menu=$('#mandate-select');menu.replaceChildren();if(state.mandate!==null&&!currentMandate()){const missing=el('option','','Mandat introuvable');missing.value=state.mandate;missing.disabled=true;menu.append(missing)}
 const query=normal($('#mandate-search').value).trim().split(/\s+/).filter(Boolean);
 const matches=state.catalog.mandats.filter(metadata=>{const country=mandateCountry(metadata),text=normal([metadata.title,metadata.person,metadata.office,metadata.territory,metadata.startYear,metadata.endYear,metadata.country,country?.label,country?.code,mandateType(metadata).label].filter(Boolean).join(' '));return query.every(term=>text.includes(term))});
 for(const type of mandateTypes){const entries=state.catalog.mandats.filter(metadata=>mandateType(metadata).id===type.id&&(matches.includes(metadata)||metadata.id===state.mandate));if(!entries.length)continue;const group=el('optgroup');group.label=type.group;for(const metadata of entries){const country=mandateCountry(metadata),option=el('option','',metadata.title+(showCountries()?' · '+(country?.label||'Pays non renseigné'):'')+(query.length&&!matches.includes(metadata)?' · mandat actuel':''));option.value=metadata.id;group.append(option)}menu.append(group)}
 if(!menu.children.length){const option=el('option','',state.catalog.legacy?'Jeu de données local':'Aucun mandat créé');option.value='';menu.append(option)}
 menu.value=state.mandate||'';const metadata=currentMandate(),territory=metadata&&!showCountries()&&normal(metadata.territory)===normal(mandateCountry(metadata)?.label)?'':metadata?.territory;$('#mandate-context').textContent=metadata?[metadata.person,metadata.office,territory,metadata.startYear+(metadata.endYear==null?' · fin non renseignée':'–'+metadata.endYear),metadata.assessmentDate?'Bilan arrêté au '+metadata.assessmentDate.split('-').reverse().join('/'):''].filter(Boolean).join(' · '):state.mandate!==null?'Ce mandat ne figure pas dans le catalogue. Choisissez un autre mandat.':state.catalog.legacy?'Données CSV dans ce dossier.':'Chaque mandat aura ses propres données et ses références.';
 const type=mandateType(metadata),badge=$('#mandate-type');badge.hidden=!metadata;badge.textContent=metadata?type.label:'';badge.className='mandate-type'+(type.id?' '+type.id:'');
 const countryBadge=$('#mandate-country');countryBadge.hidden=!metadata||!showCountries();countryBadge.textContent=metadata&&showCountries()?(mandateCountry(metadata)?.label||'Pays non renseigné'):'';
 $('#mandate-search').placeholder=showCountries()?'Nom, pays, fonction…':'Nom, fonction, période…';
 const searchState=$('#mandate-search-state');searchState.hidden=!query.length;searchState.textContent=query.length?(matches.length?matches.length+' mandat'+(matches.length>1?'s correspondent':' correspond')+' à votre recherche.':'Aucun mandat ne correspond à votre recherche.')+(metadata&&!matches.includes(metadata)?' Le mandat actuel reste sélectionné.':''):'';
 const url=new URL(location.href);if(state.mandate!==null)url.searchParams.set('mandat',state.mandate);else url.searchParams.delete('mandat');history.replaceState(null,'',url.pathname+url.search);
 $('#export-csv').href='/api/export.csv.zip'+(state.mandate?'?'+new URLSearchParams({mandat:state.mandate}):'');$('#export-csv').hidden=!metadata&&!(state.catalog.legacy&&state.mandate===null);
 $('#environment').textContent=state.catalog.demo?'Démo locale':'Local';$('#environment').classList.toggle('demo',Boolean(state.catalog.demo));
}
async function switchMandate(id){
 if(state.busy||id===state.mandate){$('#mandate-select').value=state.mandate||'';return}
 if((state.queue.length||formDirty())&&!await confirmAction('Changer de mandat et abandonner ce brouillon ?','Le lot en attente et les champs non ajoutés au lot concernent le mandat actuel. Ils seront retirés de cette page. Les données enregistrées restent inchangées.','Changer de mandat')){$('#mandate-select').value=state.mandate||'';return}
 state.queue=[];state.form=null;state.preview=null;state.schema=null;state.pendingFiles=false;$('#files-pending').hidden=true;state.mandate=id;state.table='mesures';state.page=1;state.request++;$('#search').value='';for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();clearMessage('#global-message');await start();
}
let customMandateId=false,customMandateTitle=false;
function proposeMandateNames(){
 const person=$('#mandate-person').value.trim(),office=$('#mandate-office').value.trim(),start=$('#mandate-start').value,end=$('#mandate-end').value;
 if(!customMandateId)$('#mandate-id').value=normal([person,start,end].filter(Boolean).join('-')).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
 if(!customMandateTitle)$('#mandate-name').value=[person,office,start?start+(end?'–'+end:''):''].filter(Boolean).join(' · ');
}
function renderCountryChoices(){
 const menu=$('#mandate-country-input'),countries=state.catalog?.countries||[];menu.replaceChildren();
 $('#mandate-country-field').hidden=countries.length===1;
 for(const country of countries){const option=el('option','',country.label);option.value=country.id;menu.append(option)}
 if(!countries.length){const option=el('option','','Aucun pays configuré');option.value='';menu.append(option)}
 menu.value=countries.some(country=>country.id===state.catalog.defaultCountry)?state.catalog.defaultCountry:countries.length===1?countries[0].id:'';
 if(countries.length>1&&!menu.value){const placeholder=el('option','','Choisir un pays');placeholder.value='';menu.append(placeholder);menu.value=''}
}
function openNewMandate(){if(state.busy)return;$('#mandate-form').reset();renderCountryChoices();customMandateId=false;customMandateTitle=false;clearMessage('#mandate-message');$('#mandate-dialog').showModal();$('#mandate-person').focus()}
async function createMandate(event){
 event.preventDefault();if(state.busy)return;
 if(state.queue.length&&!await confirmAction('Créer un mandat et quitter ce brouillon ?','La création ouvre le nouveau mandat vide. Le lot en attente du mandat actuel sera abandonné, sans modifier les données enregistrées.','Créer le mandat'))return;
 const values=Object.fromEntries(new FormData($('#mandate-form')));if(!(state.catalog?.countries||[]).some(country=>country.id===values.country)){showMessage('#mandate-message','Choisissez un pays présent dans le catalogue.','error');return}values.startYear=Number(values.startYear);values.endYear=values.endYear?Number(values.endYear):null;if(values.endYear!==null&&values.endYear<values.startYear){showMessage('#mandate-message','L’année de fin doit être égale ou postérieure à l’année de début.','error');return}
 setBusy(true);clearMessage('#mandate-message');try{const result=await api('/api/mandats',{method:'POST',body:values});state.queue=[];state.form=null;state.preview=null;state.schema=null;state.pendingFiles=false;$('#files-pending').hidden=true;state.mandate=result.mandat.id;state.table='mesures';state.page=1;state.request++;$('#search').value='';$('#mandate-dialog').close();await start();showMessage('#global-message','Le mandat a été créé avec sept tables vides. Ajoutez votre première mesure pour commencer.')}
 catch(error){showMessage('#mandate-message',error.message,'error')}finally{setBusy(false)}
}
function renderTables(){
 const nav=$('#tables');nav.replaceChildren();
 for(const [slug,table]of Object.entries(state.schema.tables)){const b=button('', 'table-button',()=>selectTable(slug));b.setAttribute('aria-current',slug===state.table?'true':'false');b.append(el('span','table-symbol',symbols[slug]||'◇'),el('span','',table.name),el('span','table-count',table.count));nav.append(b)}
 $('#table-title').textContent=meta(state.table).name;$('#table-description').textContent=descriptions[state.table]||'Consultez et modifiez les éléments du programme.';$('#search').setAttribute('aria-label','Rechercher dans '+meta(state.table).name);
}
async function selectTable(table){if(state.busy||!state.schema||table===state.table)return;state.table=table;state.page=1;$('#search').value='';renderTables();await loadRows()}
function empty(title,message){const block=el('div','empty');block.append(el('span','','◇'),el('h3','',title),el('p','',message));return block}
async function loadRows(){
 if(!state.schema)return;
 const request=++state.request,table=state.table;$('#list-state').textContent='Chargement…';$('#rows').setAttribute('aria-busy','true');
 try{const query=new URLSearchParams({table,q:$('#search').value,page:String(state.page),page_size:'40'});const result=await api('/api/rows?'+query);if(request!==state.request)return;
  if(result.revision!==state.revision)markStale();state.rows=result.rows;state.total=result.total;state.page=result.page;renderRows();
 }catch(error){if(request===state.request)showMessage('#global-message',error.message,'error')}
 finally{if(request===state.request){$('#list-state').textContent='';$('#rows').removeAttribute('aria-busy')}}
}
function entryFor(table,key){return state.queue.find(item=>item.op.table===table&&item.originKey===key&&item.op.action!=='add')}
function localRow(table,row){const entry=entryFor(table,rowKey(table,row));return entry?.op.action==='update'?{...row,...entry.op.changes}:row}
function renderRows(){
 const list=$('#rows');list.replaceChildren();const query=normal($('#search').value);const additions=state.queue.filter(item=>item.op.table===state.table&&item.op.action==='add');
 if(state.page===1)for(const item of additions)if(normal(Object.values(item.op.row).join(' ')).includes(query))list.append(recordCard(state.table,item.op.row,item));
 for(const row of state.rows)list.append(recordCard(state.table,localRow(state.table,row),entryFor(state.table,rowKey(state.table,row)),row));
 if(!list.children.length)list.append(empty(query?'Aucun résultat':'Cette table est vide',query?'Essayez un identifiant ou une expression plus courte.':'Utilisez « Ajouter un élément » pour préparer une première ligne.'));
 $('#add-row').textContent=state.table==='mesures'&&!meta(state.table).count?'＋ Ajouter la première mesure':'＋ Ajouter un élément';$('#result-count').textContent=state.total+' élément'+(state.total>1?'s':'')+(state.pendingFiles?' dans la vue':' enregistré'+(state.total>1?'s':''))+(additions.length?' · '+additions.length+' ajout'+(additions.length>1?'s':'')+' dans le lot':'');renderPagination();
}
function recordCard(table,row,entry,original=row){
 const article=el('article','record-card'+(entry?' pending':'')+(entry?.op.action==='delete'?' record-deleted':'')),content=el('div'),metadata=el('div','record-meta');
 metadata.append(el('span','record-id',rowKey(table,row)||'Nouvel élément'));
 const category=row['Sous-thème']||row.Thématique||row.Catégorie||row.Verdict;if(category)metadata.append(el('span','record-tag',brief(valueOf(category),70)));
 if(entry)metadata.append(el('span','record-tag pending-tag',labels[entry.op.action]+' en attente'));
 const action=()=>entry?.op.action==='delete'?openQueue():openEditor(table,original,entry);
 const title=button(brief(titleOf(table,row),240),'record-title',action);content.append(metadata,title);
 const snippet=valueOf(row.Justification||row['Limites ou incertitudes']||row['Fait établi']||row.Organisme||row.Convention||row.Nature);if(snippet&&snippet!==titleOf(table,row))content.append(el('p','record-snippet',snippet));
 const open=button(entry?.op.action==='delete'?'Voir le lot':'Modifier','row-open',action);open.setAttribute('aria-label','Ouvrir '+rowKey(table,row));article.append(content,open);return article;
}
function renderPagination(){
 const root=$('#pagination');root.replaceChildren();const pages=Math.max(1,Math.ceil(state.total/40));root.append(el('span','','Page '+state.page+' sur '+pages));const controls=el('div');
 const previous=button('Précédente','button secondary',()=>{state.page--;loadRows()}),next=button('Suivante','button secondary',()=>{state.page++;loadRows()});previous.disabled=state.page<=1;next.disabled=state.page>=pages;controls.append(previous,next);root.append(controls);
}
function valuesFromForm(){return Object.fromEntries([...$('#form-fields').querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value]))}
function equalRows(a,b,table){return fields(table).every(field=>valueOf(a?.[field])===valueOf(b?.[field]))}
function formDirty(){return Boolean(state.form&&!equalRows(valuesFromForm(),state.form.opened,state.form.table))}
function updateDirty(){const dirty=formDirty();$('#form-dirty').textContent=dirty?'Changements non ajoutés au lot':'';state.preview=null;$('#apply-preview').disabled=true}
let confirmation;
function confirmAction(title,message,label='Continuer'){
 if(confirmation)return Promise.resolve(false);$('#confirm-title').textContent=title;$('#confirm-message').textContent=message;$('#confirm-continue').textContent=label;$('#confirm-dialog').showModal();return new Promise(resolve=>{confirmation=resolve})
}
function resolveConfirm(answer){$('#confirm-dialog').close();const resolve=confirmation;confirmation=null;resolve?.(answer)}
async function canLeaveForm(){return !formDirty()||await confirmAction('Quitter sans garder ces changements ?','Les modifications de ce formulaire n’ont pas été ajoutées au lot. Les opérations déjà présentes dans le lot restent conservées.','Quitter le formulaire')}
async function closeEditor(){if(!await canLeaveForm())return;$('#edit-dialog').close();state.form=null}
async function openEditor(table,row=null,entry=null,seed={}){
 if(state.busy||!meta(table))return;
 if($('#edit-dialog').open&&!await canLeaveForm())return;
 const isNew=entry?.op.action==='add'||!row;const baseline=entry?entry.baseline:row?{...row}:{};
 const current=entry?.op.action==='add'?{...entry.op.row}:entry?.op.action==='update'?{...baseline,...entry.op.changes}:row?{...row}:{...seed};
 if(isNew&&!entry&&meta(table).suggested_id){const key=keyFields(table)[0];if(!current[key]){let candidate=meta(table).suggested_id;const used=new Set(state.queue.filter(item=>item.op.table===table).map(item=>valueOf(item.op.row?.[key]??item.op.changes?.[key])));while(used.has(candidate)){const match=candidate.match(/^(.*?)(\d+)$/);if(!match)break;candidate=match[1]+String(Number(match[2])+1).padStart(match[2].length,'0')}current[key]=candidate}}
 const complete=Object.fromEntries(fields(table).map(field=>[field,valueOf(current[field])]));
 state.form={table,isNew,baseline,opened:complete,originKey:entry?.originKey??(row?rowKey(table,row):null),entryId:entry?.clientId||null,relations:null};
 $('#edit-table').textContent=meta(table).name;$('#edit-title').textContent=isNew?'Ajouter un élément':rowKey(table,current);$('#stage-row').textContent=entry?'Mettre à jour le lot':'Ajouter au lot';$('#delete-row').hidden=isNew;$('#form-dirty').textContent='';$('#field-search').value='';clearMessage('#form-message');renderFields(table,complete);selectTab('fields');if(!$('#edit-dialog').open)$('#edit-dialog').showModal();
 const first=$('#form-fields').querySelector('[data-field]');first?.focus();loadRelations();
}
function renderFields(table,row){
 const root=$('#form-fields');root.replaceChildren();const essential=new Set([...keyFields(table),...meta(table).required,'Sous-thème','Nature']);const extra=el('details','extra-fields'),summary=el('summary','','Champs complémentaires');const extraBody=el('div','extra-fields-body');extra.append(summary,extraBody);
 for(const [index,field]of fields(table).entries()){
  const value=valueOf(row[field]),isKey=keyFields(table).includes(field),long=!isKey&&(value.length>95||/mesure$|titre$|justification|limite|citation exacte|fait établi|convention|résumé|commentaire|explication|observation|description|précision|motif|raison|accès lors|origine et/i.test(field));
  const label=el('label','form-field'+(long?' wide':''));label.dataset.fieldLabel=field;const heading=el('span','',field);if(isKey)heading.append(el('span','key-label','Clé'));label.append(heading);
  const input=el(long?'textarea':'input');input.id='edit-field-'+index;input.dataset.field=field;input.value=value;if(!long)input.type='text';else input.rows=value.length>400?5:3;input.autocomplete='off';label.htmlFor=input.id;label.append(input);
  if(field==='ID citation')label.append(el('small','','Peut rester vide à l’ajout : l’identifiant sera généré.'));
  if(essential.has(field)||fields(table).length<=9)root.append(label);else extraBody.append(label);
 }
 if(extraBody.children.length){summary.textContent='Champs complémentaires ('+extraBody.children.length+')';root.append(extra)}$('#no-fields').hidden=true;
}
function filterFields(){
 const query=normal($('#field-search').value);let found=0;for(const label of $('#form-fields').querySelectorAll('[data-field-label]')){label.hidden=!normal(label.dataset.fieldLabel).includes(query);if(!label.hidden)found++}
 const extra=$('#form-fields .extra-fields');if(extra){extra.open=Boolean(query);extra.hidden=![...extra.querySelectorAll('[data-field-label]')].some(label=>!label.hidden)}$('#no-fields').hidden=found>0;
}
function selectTab(name){for(const tab of ['fields','relations']){$('#'+tab+'-tab').setAttribute('aria-selected',tab===name?'true':'false');$('#'+tab+'-tab').tabIndex=tab===name?0:-1;$('#'+tab+'-panel').hidden=tab!==name}$('#stage-row').hidden=name!=='fields';$('#delete-row').hidden=state.form?.isNew||name!=='fields'}
async function loadRelations(){
 const form=state.form;$('#relations').replaceChildren();if(form.isNew){$('#relation-state').textContent='Les relations seront disponibles après l’enregistrement de cet élément.';return}
 $('#relation-state').textContent='Chargement des éléments liés…';try{const result=await api('/api/related?'+new URLSearchParams({table:form.table,id:form.originKey}));if(state.form!==form)return;form.relations=result.tables;renderRelations(result.tables);$('#relation-state').textContent=state.pendingFiles?'Relations rapprochées depuis les fichiers, avant validation. Aucun lien n’a encore été réécrit.':'Relations de la version enregistrée. Les changements du lot apparaîtront dans l’aperçu.'}
 catch(error){if(state.form===form)$('#relation-state').textContent=error.message}
}
function renderRelations(tables){
 const root=$('#relations');root.replaceChildren();const form=state.form;
 for(const [table,group]of Object.entries(tables)){if(!meta(table))continue;const section=el('section','relation-group'),header=el('div','relation-heading');header.append(el('h3','',meta(table).name+' · '+group.count));
  if(form.table==='mesures'&&['bilans','preuves','citations','thematiques'].includes(table)){const seed={'ID mesure':form.originKey};header.append(button('＋ Ajouter','button secondary',()=>openEditor(table,null,null,seed)))}
  section.append(header);for(const row of group.rows){const entry=el('div','relation-row');entry.append(el('small','',rowKey(table,row)),button(brief(titleOf(table,row),200),'',()=>openEditor(table,row,entryFor(table,rowKey(table,row)))));section.append(entry)}
  if(!group.rows.length)section.append(el('p','relation-empty','Aucun élément lié enregistré.'));else if(group.count>group.rows.length)section.append(el('p','relation-empty',group.rows.length+' éléments affichés sur '+group.count+'. Utilisez la table pour les retrouver.'));root.append(section);
 }
 if(!root.children.length)root.append(el('p','muted','Aucune relation à afficher pour cet élément.'));
}
function stageForm(event){
 event.preventDefault();if(state.busy)return;const form=state.form;if(!form)return;const row=valuesFromForm();
 const changes=Object.fromEntries(fields(form.table).filter(field=>valueOf(form.baseline[field])!==row[field]).map(field=>[field,row[field]]));
 if(!form.isNew&&['mesures','sources','preuves'].includes(form.table)){const key=keyFields(form.table)[0];if(key in changes&&Object.keys(changes).length>1){showMessage('#form-message','Pour reconnaître ce renommage, modifiez uniquement l’identifiant dans ce lot. Enregistrez-le avant de modifier les autres champs.','warning');return}}
 const previous=state.queue.find(item=>item.clientId===form.entryId);if(!form.isNew&&!Object.keys(changes).length){if(previous)state.queue=state.queue.filter(item=>item!==previous);$('#edit-dialog').close();state.form=null;queueChanged();showMessage('#global-message',previous?'L’opération a été retirée : les valeurs correspondent à la version enregistrée.':'Aucun champ n’a changé.');return}
 const op=form.isNew?{action:'add',table:form.table,row}:{action:'update',table:form.table,id:form.originKey,changes};
 const item={clientId:previous?.clientId||crypto.randomUUID(),originKey:form.originKey,baseline:{...form.baseline},op};if(previous)state.queue[state.queue.indexOf(previous)]=item;else state.queue.push(item);
 $('#edit-dialog').close();state.form=null;queueChanged();showMessage('#global-message','Le changement a été ajouté au lot. Prévisualisez le lot avant de l’enregistrer.');
}
function queueChanged(){state.preview=null;updateQueue();renderRows();if($('#queue-dialog').open)renderQueue()}
function updateQueue(){const count=state.queue.length;$('#files-preview').hidden=Boolean(count);$('#pending-bar').hidden=!count;$('#pending-count').textContent=count+' opération'+(count>1?'s':'')+' en attente';$('#preview-open').disabled=state.busy||state.stale;$('#queue-preview').disabled=state.busy||state.stale||!count;$('#apply-preview').disabled=state.busy||state.stale||!state.preview;$('#clear-queue').disabled=state.busy||!count}
function openQueue(){if(state.busy)return;renderQueue();if(!$('#queue-dialog').open)$('#queue-dialog').showModal()}
function renderQueue(){
 const root=$('#queue-list');root.replaceChildren();if(!state.queue.length){root.append(empty('Le lot est vide','Ajoutez ou modifiez un élément pour préparer un changement.'));return}
 for(const item of state.queue){const op=item.op,row=op.row||{...item.baseline,...op.changes},card=el('article','queue-item'),content=el('div');content.append(el('span','action-tag '+op.action,labels[op.action]),el('h3','',meta(op.table).name+' · '+(rowKey(op.table,row)||'Nouvel élément')),el('p','',brief(titleOf(op.table,row),180)));
  if(op.action==='update')content.append(el('p','',Object.keys(op.changes).join(' · ')));if(op.cascade)content.append(el('p','','Avec suppression des bilans, preuves, citations et associations liés. Les sources restent conservées.'));
  const controls=el('div');if(op.action!=='delete')controls.append(button('Modifier','button secondary',()=>{if(state.busy)return;$('#queue-dialog').close();openEditor(op.table,item.baseline,item)}));controls.append(button('Retirer','button danger-quiet',()=>{if(state.busy)return;state.queue=state.queue.filter(entry=>entry!==item);queueChanged()}));card.append(content,controls);root.append(card);
 }
}
async function clearQueue(){if(state.busy||!state.queue.length)return;if(!await confirmAction('Annuler tout le lot ?','Les '+state.queue.length+' opérations en attente seront retirées. Aucun fichier enregistré ne sera modifié.','Annuler le lot'))return;state.queue=[];queueChanged();$('#queue-dialog').close();showMessage('#global-message','Le lot en attente a été annulé.')}
function openDelete(){if(state.busy)return;const form=state.form;$('#delete-label').textContent=meta(form.table).name+' · '+form.originKey+' — '+brief(titleOf(form.table,form.baseline),180);$('#cascade').checked=false;$('#cascade-wrap').hidden=form.table!=='mesures';const related=form.relations?Object.entries(form.relations).filter(([table])=>['bilans','preuves','citations','thematiques'].includes(table)).map(([table,group])=>group.count+' '+meta(table).name.toLowerCase()).join(' · '):'';$('#delete-related').textContent=form.table==='mesures'?(related||'Les dépendances seront vérifiées pendant la prévisualisation.'):'Les références encore utilisées seront vérifiées pendant la prévisualisation.';$('#delete-dialog').showModal()}
function stageDelete(){if(state.busy)return;const form=state.form;const previous=state.queue.find(item=>item.clientId===form.entryId)||entryFor(form.table,form.originKey);const op={action:'delete',table:form.table,id:form.originKey};if(form.table==='mesures'&&$('#cascade').checked)op.cascade=true;const item={clientId:previous?.clientId||crypto.randomUUID(),originKey:form.originKey,baseline:form.baseline,op};if(previous)state.queue[state.queue.indexOf(previous)]=item;else state.queue.push(item);$('#delete-dialog').close();$('#edit-dialog').close();state.form=null;queueChanged();showMessage('#global-message','La suppression a été ajoutée au lot. Aucun fichier n’a encore été modifié.')}
const sizeOf=value=>Array.isArray(value)?value.length:value&&typeof value==='object'?Object.keys(value).length:0;
function changeTotals(changes){return Object.values(changes||{}).reduce((counts,table)=>{counts.added+=sizeOf(table.added);counts.modified+=sizeOf(table.modified);counts.deleted+=sizeOf(table.deleted);counts.renamed+=sizeOf(table.renamed);return counts},{added:0,modified:0,deleted:0,renamed:0})}
async function previewOperations(){
 if((!state.queue.length&&!state.pendingFiles)||state.stale||state.busy)return;$('#queue-dialog').close();clearMessage('#global-message');setBusy(true,'Vérification du lot…');try{const preview=await api('/api/preview',{method:'POST',body:{operations:state.queue.map(item=>item.op),expected_revision:state.revision}});showPreview(preview)}
 catch(error){showMessage('#global-message',error.message,'error')}
 finally{setBusy(false)}
}
function showPreview(preview){
 state.preview={...preview};$('#preview-retry').hidden=true;$('#preview-intro').textContent=(currentMandate()?'Mandat : '+currentMandate().title+'. ':'')+(preview.type==='sync'?'Cet aperçu vérifie les changements déjà présents dans les CSV et les réparations de liens à enregistrer.':'Cet aperçu est calculé sur les données actuelles et inclut les changements propagés aux éléments liés.');
 const counts=changeTotals(preview.type==='sync'?preview.pending_input_changes:preview.changes),summary=$('#preview-summary');summary.replaceChildren();for(const [key,label]of [['added','Ajouts'],['modified','Modifications'],['deleted','Suppressions'],['renamed','Renommages']]){const stat=el('div','summary-stat');stat.append(el('strong','',counts[key]),el('span','',label));summary.append(stat)}
 const notices=$('#preview-notices');notices.replaceChildren();const pending=changeTotals(preview.pending_input_changes);if(Object.values(pending).some(Boolean)){const notice=el('div','notice warning');notice.append(el('strong','','Des changements de fichiers étaient déjà présents.'),el('p','','L’enregistrement inclut leur synchronisation : '+pending.added+' ajouts, '+pending.modified+' modifications, '+pending.deleted+' suppressions et '+pending.renamed+' renommages.'));notices.append(notice)}
 const renames=[];for(const changeset of [preview.pending_input_changes,preview.changes])for(const [table,changes]of Object.entries(changeset||{}))for(const [oldId,newId]of Object.entries(changes.renamed||{})){const label=(meta(table)?.name||table)+' : '+oldId+' → '+newId;if(!renames.includes(label))renames.push(label)}
 if(renames.length){const notice=el('div','notice');notice.append(el('strong','','Les anciens identifiants restent reliés aux nouveaux.'));const list=el('ul','alias-list');for(const rename of renames)list.append(el('li','',rename));notice.append(list);notices.append(notice)}
 const details=$('#preview-details');details.replaceChildren();for(const detail of preview.details||[])details.append(changeCard(detail));if(!details.children.length)details.append(empty('Aucune différence de champ à afficher','Les valeurs sont déjà présentes dans les CSV. L’enregistrement validera leur suivi et les identifiants détectés.'));
 clearMessage('#preview-message');$('#apply-preview').disabled=state.stale;$('#preview-dialog').showModal();
}
function changeCard(detail){
 const card=el('details','change-card'),summary=el('summary');summary.append(el('span','action-tag '+detail.action,labels[detail.action]||detail.action),el('span','',(meta(detail.table)?.name||detail.table)+' · '+detail.id),el('span','muted small',(detail.fields||[]).length+' champ'+((detail.fields||[]).length>1?'s':'')));card.append(summary);
 let rendered=false;card.addEventListener('toggle',()=>{if(!card.open||rendered)return;rendered=true;for(const field of detail.fields||[]){const diff=el('div','field-diff'),columns=el('div','diff-columns');diff.append(el('h4','',field.field));for(const [key,label]of [['before','Avant'],['after','Après']]){const value=el('div','diff-value '+key);const content=valueOf(field[key]);value.append(el('small','',label),el('p',content?'':'empty-value',content||'Vide'));columns.append(value)}diff.append(columns);card.append(diff)}});return card;
}
async function applyPreview(){
 if(!state.preview||state.stale||state.busy)return;setBusy(true);clearMessage('#preview-message');const preview=state.preview;
 try{const result=await api('/api/apply',{method:'POST',body:{preview_id:preview.preview_id}});if(!result.applied)throw Error('Le serveur n’a pas confirmé l’enregistrement. Rechargez les données avant de réessayer.');state.queue=[];state.preview=null;$('#preview-dialog').close();await start();showMessage('#global-message',result.generated===false?'Les données ont été enregistrées. La préparation des fiches a échoué : '+(result.generation_error||'consultez le terminal local avant de publier.'):'Les données ont été enregistrées'+(result.generated?' et les fiches préparées':'')+'. Le site publié reste inchangé.',result.generated===false?'warning':'info')}
 catch(error){showMessage('#preview-message',error.message+(error.code==='preview_expired'?' Votre lot est conservé. Recalculez l’aperçu pour le vérifier à nouveau.':''),'error');if(error.code==='preview_expired'){$('#preview-retry').hidden=false;$('#preview-retry').onclick=()=>{if(state.busy)return;$('#preview-dialog').close();previewOperations()}}if(error.status===409)$('#apply-preview').disabled=true}
 finally{setBusy(false);updateQueue()}
}
async function refresh(){
 if(state.busy)return;if((state.queue.length||formDirty())&&!await confirmAction('Abandonner le brouillon et recharger ?','Le lot et les changements non ajoutés au lot seront retirés de cette page. Les fichiers enregistrés seront relus, sans rejouer les anciennes opérations.','Abandonner et recharger'))return;
 state.queue=[];state.preview=null;state.form=null;for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();clearMessage('#global-message');state.page=1;await start();
}
async function exportCSV(event){
 event.preventDefault();if(state.busy)return;if(state.pendingFiles){showMessage('#global-message','Vérifiez puis enregistrez les changements de fichiers avant d’exporter les CSV.','warning');return}
 try{const response=await fetch($('#export-csv').href,{cache:'no-store'});if(!response.ok){const result=await response.json();throw Error((result.error||'L’export n’a pas abouti.')+(result.code==='sync_required'?' Cliquez sur Actualiser pour relire les fichiers.':''))}const url=URL.createObjectURL(await response.blob()),link=el('a');link.href=url;link.download='clair-'+(state.mandate||'donnees')+'-csv.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(error){showMessage('#global-message',error.message,'error')}
}
let searchTimer;
$('#search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.page=1;loadRows()},220)});
$('#export-csv').onclick=exportCSV;
$('#mandate-search').oninput=()=>{if(!state.busy)renderMandates()};$('#mandate-select').onchange=event=>switchMandate(event.target.value);$('#mandate-new').onclick=openNewMandate;$('#mandate-form').onsubmit=createMandate;
for(const id of ['mandate-person','mandate-office','mandate-start','mandate-end'])$('#'+id).oninput=proposeMandateNames;$('#mandate-id').oninput=()=>{customMandateId=true};$('#mandate-name').oninput=()=>{customMandateTitle=true};$('#mandate-dialog').addEventListener('cancel',event=>{if(state.busy)event.preventDefault()});
$('#add-row').onclick=()=>openEditor(state.table);$('#refresh').onclick=refresh;$('#stale-reload').onclick=refresh;$('#edit-close').onclick=closeEditor;
$('#edit-dialog').addEventListener('cancel',event=>{event.preventDefault();closeEditor()});$('#edit-form').onsubmit=stageForm;$('#form-fields').addEventListener('input',updateDirty);$('#field-search').oninput=filterFields;
$('#fields-tab').onclick=()=>selectTab('fields');$('#relations-tab').onclick=()=>selectTab('relations');$('.edit-tabs').addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const tab=event.key==='Home'?'fields':event.key==='End'?'relations':$('#fields-tab').getAttribute('aria-selected')==='true'?'relations':'fields';selectTab(tab);$('#'+tab+'-tab').focus()}});
$('#delete-row').onclick=openDelete;$('#delete-confirm').onclick=stageDelete;$('#queue-open').onclick=openQueue;$('#clear-queue').onclick=clearQueue;$('#preview-open').onclick=previewOperations;$('#files-preview').onclick=previewOperations;$('#queue-preview').onclick=previewOperations;$('#apply-preview').onclick=applyPreview;
$('#confirm-cancel').onclick=()=>resolveConfirm(false);$('#confirm-continue').onclick=()=>resolveConfirm(true);$('#confirm-dialog').addEventListener('cancel',event=>{event.preventDefault();resolveConfirm(false)});

for(const node of document.querySelectorAll('[data-close]'))node.onclick=()=>{if(['preview-dialog','mandate-dialog'].includes(node.dataset.close)&&state.busy)return;$('#'+node.dataset.close).close()};
$('#preview-dialog').addEventListener('cancel',event=>{if(state.busy)event.preventDefault()});

window.addEventListener('beforeunload',event=>{if(state.queue.length||formDirty()){event.preventDefault();event.returnValue=''}});
start();
