#!/usr/bin/env python3
"""Clair's local editor: preview immutable changes before writing canonical CSV."""
from __future__ import annotations
import argparse
import copy
import io
import json
import os
import re
from pathlib import Path
import secrets
import shutil
import tempfile
import threading
import time
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
import webbrowser
import zipfile
import dataset
import prepare_data
import mandates

ROOT=Path(__file__).resolve().parents[1]
MAX_BODY=20*1024*1024
PREVIEW_TTL=15*60
MAX_PREVIEWS=20
STATIC={'/editor/':('index.html','text/html; charset=utf-8'),
        '/editor/index.html':('index.html','text/html; charset=utf-8'),
        '/editor/editor.js':('editor.js','text/javascript; charset=utf-8'),
        '/editor/editor.css':('editor.css','text/css; charset=utf-8'),
        '/editor/favicon.svg':('favicon.svg','image/svg+xml')}

class EditorError(ValueError):
    def __init__(self,message,code='invalid_request',status=400):
        super().__init__(message);self.code=code;self.status=status

def _fold(value):
    return ''.join(c for c in unicodedata.normalize('NFD',str(value)).casefold() if not unicodedata.combining(c))

def _copy_inputs(root,target,documents=False):
    """Copy only known dataset files; never credentials, Git data, or executable code."""
    (target/'config.json').write_bytes((root/'config.json').read_bytes())
    for folder in ('data/csv','data/normalized'):
        src=root/folder
        if src.exists():shutil.copytree(src,target/folder)
    for name in ('data/input-state.json','data/aliases.json'):
        src=root/name
        if src.exists():
            (target/name).parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,target/name)
    if documents:
        for folder in ('documents','content'):
            if (root/folder).exists():shutil.copytree(root/folder,target/folder)

def _saved_data(root):
    data=dataset.read_csv(root);dataset._check_rows(data);return data

def _has_changes(changes):
    return any(bool(table.get(kind)) for table in changes.values() for kind in ('added','modified','deleted','renamed'))

def _details(before,after):
    result=[]
    for name,(slug,_) in dataset.SHEETS.items():
        old={dataset.row_key(name,r):r for r in before[name]};new={dataset.row_key(name,r):r for r in after[name]}
        for key in sorted(old.keys()|new.keys()):
            a,b=old.get(key,{}),new.get(key,{})
            fields=[{'field':field,'before':a.get(field),'after':b.get(field)} for field in dict.fromkeys([*a,*b]) if a.get(field)!=b.get(field)]
            if key not in old or key not in new or fields:
                result.append({'table':slug,'id':key,'action':'add' if key not in old else 'delete' if key not in new else 'update','fields':fields})
    return result

class EditorService:
    def __init__(self,root=ROOT,demo=False,assets_root=None,token=None,mandate_id=None):
        self.root=Path(root).resolve();self.demo=bool(demo);self.assets_root=Path(assets_root or ROOT/'editor').resolve()
        self.token=token or secrets.token_urlsafe(32);self.mandate_id=mandate_id;self.previews={};self._mutex=threading.RLock()

    def _expire(self):
        now=time.monotonic()
        for key,value in list(self.previews.items()):
            if value['expires_at']<=now:del self.previews[key]

    def _check_revision(self,expected):
        if not isinstance(expected,str) or not expected:raise EditorError('La révision des données est requise. Rechargez les données.','revision_required')
        if expected!=dataset.revision(self.root):raise EditorError('Les données ont changé depuis la lecture. Rechargez-les et vérifiez un nouvel aperçu.','stale_revision',409)

    def state(self):
        with self._mutex,dataset._lock(self.root):
            # Reconciliation is a projection here: no CSV, alias or ledger is written.
            data,aliases,pending,retired=dataset._plan(self.root)
            result={'revision':dataset.revision(self.root),'token':self.token,'demo':self.demo,'mandat':self.mandate_id,
              'tables':{slug:{'name':name,'key':dataset.KEYS[name],'fields':dataset._fields(name,data[name],self.root),'required':required,'count':len(data[name])} for name,(slug,required) in dataset.SHEETS.items()},
              'pending_input_changes':pending,'sync_required':_has_changes(pending)}
            ledger={'retired':retired}
            for name,field in dataset.PRIMARY.items():
                ids=set(ledger.get('retired',{}).get(name,[]))|set(aliases.get(name,{}))|set(aliases.get(name,{}).values())|{r[field] for r in data[name]}
                numbers=[int(identifier.rsplit('-',1)[1]) for identifier in ids if isinstance(identifier,str) and re.fullmatch(dataset.ID_PATTERNS[field],identifier)]
                prefix={'Mesures':'M','Sources':'SRC','Preuves':'P'}[name]
                result['tables'][dataset.SHEETS[name][0]]['suggested_id']=f'{prefix}-{max(numbers,default=0)+1:03d}'
            return result

    def rows(self,table,q='',page=1,page_size=40):
        name=dataset._table(table)
        try:page=int(page);page_size=int(page_size)
        except (TypeError,ValueError):raise EditorError('Pagination invalide.')
        if page<1 or page_size<1 or page_size>200:raise EditorError('page doit être positive et page_size compris entre 1 et 200.')
        with self._mutex,dataset._lock(self.root):
            rows=dataset._plan(self.root)[0][name];query=_fold(q)
            selected=[r for r in rows if query in _fold(dataset.canonical(r))]
            return {'table':dataset.SHEETS[name][0],'rows':selected[(page-1)*page_size:page*page_size],
              'total':len(selected),'page':page,'page_size':page_size,'revision':dataset.revision(self.root)}

    def related(self,table,id):
        name=dataset._table(table)
        with self._mutex,dataset._lock(self.root):
            data,aliases,_,_=dataset._plan(self.root);tables={};id=aliases.get(name,{}).get(id,id)
            if name=='Mesures':
                for child in ('Bilan','Preuves','Citations','Par thématique'):
                    rows=[r for r in data[child] if r.get('ID mesure')==id]
                    tables[dataset.SHEETS[child][0]]={'count':len(rows),'rows':rows}
                source_ids={r['ID source'] for child in ('Preuves','Citations') for r in tables[dataset.SHEETS[child][0]]['rows']}
                rows=[r for r in data['Sources'] if r['ID source'] in source_ids]
                tables['sources']={'count':len(rows),'rows':rows}
            elif name=='Sources':
                for child in ('Preuves','Citations'):
                    rows=[r for r in data[child] if r.get('ID source')==id]
                    tables[dataset.SHEETS[child][0]]={'count':len(rows),'rows':rows}
                measure_ids={r['ID mesure'] for child in ('Preuves','Citations') for r in tables[dataset.SHEETS[child][0]]['rows']}
                rows=[r for r in data['Mesures'] if r['ID mesure'] in measure_ids]
                tables['mesures']={'count':len(rows),'rows':rows}
            else:
                row=next((r for r in data[name] if dataset.row_key(name,r)==id),{})
                for child,field in (('Mesures','ID mesure'),('Sources','ID source')):
                    rows=[r for r in data[child] if row.get(field) and r.get(field)==row[field]]
                    tables[dataset.SHEETS[child][0]]={'count':len(rows),'rows':rows}
            return {'tables':tables}

    def _snapshot(self,target,expected):
        # Release the dataset lock before calling dataset's own locked operations.
        with dataset._lock(self.root):
            self._check_revision(expected);_copy_inputs(self.root,target)
            self._check_revision(expected)

    def _store_preview(self,stage,before,revision,result,sync_only=False):
        self._check_revision(revision);self._expire()
        if len(self.previews)>=MAX_PREVIEWS:raise EditorError('Trop d’aperçus en attente. Réessayez après leur expiration.','preview_limit')
        after=_saved_data(stage);files={}
        for slug,_ in dataset.SHEETS.values():
            name=f'data/csv/{slug}.csv';files[name]=(stage/name).read_bytes()
        for name in ('data/input-state.json','data/aliases.json'):files[name]=(stage/name).read_bytes()
        key=secrets.token_urlsafe(24)
        payload={**result,'applied':False,'preview_id':key,'revision':revision,'type':'sync' if sync_only else 'edit','mandat':self.mandate_id,
            'details':_details(before,after),'expires_in':PREVIEW_TTL}
        self.previews[key]={'expires_at':time.monotonic()+PREVIEW_TTL,'revision':revision,'files':files,'payload':copy.deepcopy(payload)}
        return copy.deepcopy(payload)

    def preview(self,operations,expected_revision):
        if not isinstance(operations,list) or len(operations)>500:raise EditorError('Fournir une liste de 0 à 500 opérations.')
        if any(not isinstance(op,dict) for op in operations):raise EditorError('Chaque opération doit être un objet JSON.')
        with self._mutex,tempfile.TemporaryDirectory(prefix='clair-preview-') as folder:
            stage=Path(folder);self._snapshot(stage,expected_revision);before=dataset.read_csv(stage)
            dry=dataset.apply_operations(copy.deepcopy(operations),apply=False,root=stage)
            if not operations and not _has_changes(dry['pending_input_changes']):raise EditorError('Aucun changement de fichiers à synchroniser.','nothing_to_sync')
            dataset.apply_operations(copy.deepcopy(operations),apply=True,root=stage)
            return self._store_preview(stage,before,expected_revision,dry,sync_only=not operations)

    def apply(self,preview_id):
        with self._mutex,dataset._lock(self.root):
            self._expire();preview=self.previews.get(preview_id)
            if not preview:raise EditorError('Cet aperçu a expiré ou a déjà été appliqué. Créez un nouvel aperçu.','preview_expired',409)
            self._check_revision(preview['revision'])
            dataset._transaction(self.root,preview['files'])
            del self.previews[preview_id]
            result={**copy.deepcopy(preview['payload']),'applied':True,'revision':dataset.revision(self.root)}
            try:
                generated,report=prepare_data.generate(root=self.root)
                changes=prepare_data.apply_generated(self.root,generated)
                result.update(generated=True,generated_files={key:len(value) for key,value in changes.items()})
            except Exception as error:
                result.update(generated=False,generation_error='Les données sont enregistrées, mais les fiches n’ont pas été régénérées : '+str(error))
            return result

    def export_csv_zip(self):
        with self._mutex,dataset._lock(self.root):
            # Export actual persisted rows only once their reconciliation was approved.
            if _has_changes(dataset._plan(self.root)[2]):raise EditorError('Des changements de fichiers doivent être vérifiés et enregistrés dans l’éditeur avant l’export CSV.','sync_required',409)
            data=_saved_data(self.root);out=io.BytesIO()
            with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as archive:
                for path,blob in dataset._csv_bytes(data,self.root).items():archive.writestr(Path(path).name,blob)
            return out.getvalue()


class EditorRepository:
    """Each request resolves its own mandate; tabs never share an active selection."""
    def __init__(self,root=ROOT,demo=False,assets_root=None):
        self.root=Path(root).resolve();self.demo=bool(demo);self.assets_root=Path(assets_root or ROOT/'editor').resolve()
        self.token=secrets.token_urlsafe(32);self.services={};self._mutex=threading.RLock()

    def catalog(self):
        result=mandates.catalog(self.root)
        if not (self.root/'mandats/index.json').is_file():result['legacy']=(self.root/'data/csv').is_dir()
        return {**result,'token':self.token,'demo':self.demo}

    def service(self,mandate_id=None):
        with self._mutex:
            if (self.root/'mandats/index.json').is_file():
                if not mandate_id:raise EditorError('Choisissez un mandat pour cette opération.','mandat_required')
                bundle=mandates.resolve(self.root,mandate_id)
            else:
                if mandate_id:raise EditorError('Mandat introuvable dans ce dossier.','unknown_mandat',404)
                bundle=self.root
            key=mandate_id or ''
            if key not in self.services or self.services[key].root!=bundle:self.services[key]=EditorService(bundle,self.demo,self.assets_root,self.token,mandate_id)
            return self.services[key]

    def create(self,metadata):
        with self._mutex:
            created=mandates.create_mandate(self.root,metadata)
            return {'created':True,'mandat':created,'catalog':self.catalog()}


def _copy_repository(root,target):
    """Copy the catalog and every independent bundle for an isolated demo."""
    if not (root/'mandats/index.json').is_file():
        with dataset._lock(root):_copy_inputs(root,target,documents=True)
        return
    catalog=mandates.catalog(root);(target/'mandats').mkdir(parents=True)
    for metadata in catalog['mandats']:
        source=mandates.resolve(root,metadata['id']);destination=target/source.relative_to(root);destination.mkdir(parents=True)
        with dataset._lock(source):_copy_inputs(source,destination,documents=True)
    (target/'mandats/index.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

class EditorHTTPServer(ThreadingHTTPServer):
    daemon_threads=True
    def server_close(self):
        super().server_close()
        if getattr(self,'_demo_tmp',None):self._demo_tmp.cleanup();self._demo_tmp=None

class EditorHandler(BaseHTTPRequestHandler):
    server_version='ClairEditor/1'
    def log_message(self,format,*args):pass
    def _secure(self,mutating=False):
        if not self.server.container_binding and self.client_address[0]!='127.0.0.1':raise EditorError('Accès local uniquement.','forbidden',403)
        host=self.headers.get('Host','');port=self.server.server_address[1]
        if len(self.headers.get_all('Host',[]))!=1 or host not in {f'127.0.0.1:{port}',f'localhost:{port}'}:raise EditorError('Hôte non autorisé.','forbidden_host',403)
        origin=self.headers.get('Origin')
        if origin and origin!=f'http://{host}':raise EditorError('Origine non autorisée.','forbidden_origin',403)
        if mutating:
            if origin!=f'http://{host}':raise EditorError('Origine locale requise.','forbidden_origin',403)
            if not secrets.compare_digest(self.headers.get('X-Clair-Token',''),self.server.repository.token):raise EditorError('Jeton de session invalide. Rechargez l’éditeur.','forbidden_token',403)
    def _send(self,status,blob,content_type='application/json; charset=utf-8',filename=None,location=None):
        self.send_response(status);self.send_header('Content-Type',content_type);self.send_header('Content-Length',str(len(blob)))
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Frame-Options','DENY');self.send_header('Referrer-Policy','no-referrer');self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        if filename:self.send_header('Content-Disposition',f'attachment; filename="{filename}"')
        if location:self.send_header('Location',location)
        self.end_headers();self.wfile.write(blob)
    def _json(self,status,value):self._send(status,json.dumps(value,ensure_ascii=False).encode())
    def _error(self,error):
        if isinstance(error,EditorError):self._json(error.status,{'error':str(error),'code':error.code})
        elif isinstance(error,(ValueError,KeyError,TypeError)):self._json(400,{'error':str(error),'code':'invalid_data'})
        else:self._json(500,{'error':'Une erreur interne empêche cette opération. Les données enregistrées doivent être revérifiées.','code':'internal_error'})
    def _body(self):
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))!=1:raise EditorError('Taille de requête requise.','invalid_body')
        try:size=int(self.headers['Content-Length'])
        except ValueError:raise EditorError('Taille de requête invalide.','invalid_body')
        if size<0 or size>MAX_BODY:raise EditorError('La requête dépasse la limite de 20 Mo.','body_too_large')
        value=self.rfile.read(size)
        if len(value)!=size:raise EditorError('Requête incomplète.','invalid_body')
        return value
    def _selected_service(self,query):
        values=query.get('mandat',[])
        if len(values)>1:raise EditorError('Un seul mandat peut être sélectionné.','invalid_mandat')
        return self.server.repository.service(values[0] if values else None)
    def do_GET(self):
        try:
            self._secure();url=urlsplit(self.path);query=parse_qs(url.query,keep_blank_values=True);get=lambda name,default='':query.get(name,[default])[0];repository=self.server.repository
            if url.path=='/':self._send(302,b'',location='/editor/');return
            if url.path in STATIC:
                filename,kind=STATIC[url.path];path=repository.assets_root/filename
                if not path.is_file() or path.is_symlink():raise EditorError('Interface locale introuvable.','not_found',404)
                self._send(200,path.read_bytes(),kind);return
            if url.path=='/api/mandats':self._json(200,repository.catalog());return
            if url.path not in {'/api/state','/api/rows','/api/related','/api/export.csv.zip'}:raise EditorError('Ressource introuvable.','not_found',404)
            service=self._selected_service(query)
            if url.path=='/api/state':self._json(200,service.state())
            elif url.path=='/api/rows':self._json(200,service.rows(get('table'),get('q'),get('page','1'),get('page_size','40')))
            elif url.path=='/api/related':self._json(200,service.related(get('table'),get('id')))
            elif url.path=='/api/export.csv.zip':self._send(200,service.export_csv_zip(),'application/zip','clair-csv.zip')
        except Exception as error:self._error(error)
    def do_POST(self):
        try:
            self._secure(mutating=True);url=urlsplit(self.path)
            if url.path not in {'/api/mandats','/api/preview','/api/apply'}:raise EditorError('Ressource introuvable.','not_found',404)
            body=self._body()
            try:payload=json.loads(body)
            except (ValueError,UnicodeError):raise EditorError('JSON invalide.','invalid_json')
            if not isinstance(payload,dict):raise EditorError('Un objet JSON est requis.','invalid_json')
            if url.path=='/api/mandats':result=self.server.repository.create(payload)
            else:
                service=self._selected_service(parse_qs(url.query,keep_blank_values=True))
                if url.path=='/api/preview':result=service.preview(payload.get('operations'),payload.get('expected_revision'))
                else:
                    if set(payload)!={'preview_id'} or not isinstance(payload.get('preview_id'),str):raise EditorError('L’application attend uniquement preview_id.','invalid_request')
                    result=service.apply(payload['preview_id'])
            self._json(200,result)
        except Exception as error:self._error(error)
    def do_OPTIONS(self):self._json(403,{'error':'Les appels depuis un autre site ne sont pas autorisés.','code':'forbidden_origin'})

def make_server(root=ROOT,port=0,demo=False,assets_root=None,host='127.0.0.1'):
    if host not in ('127.0.0.1','0.0.0.0'):raise ValueError('Écoute autorisée : 127.0.0.1, ou 0.0.0.0 explicitement pour un conteneur.')
    root=Path(root).resolve();temporary=None
    if demo:
        temporary=tempfile.TemporaryDirectory(prefix='clair-demo-');stage=Path(temporary.name)
        _copy_repository(root,stage)
        root=stage
    try:
        repository=EditorRepository(root,demo=demo,assets_root=assets_root)
        server=EditorHTTPServer((host,int(port)),EditorHandler);server.repository=repository;server.csrf_token=repository.token;server._demo_tmp=temporary;server.container_binding=host=='0.0.0.0'
        return server
    except Exception:
        if temporary:temporary.cleanup()
        raise

def create_server(root=ROOT,host='127.0.0.1',port=0,demo=False,assets_root=None):
    return make_server(root,port=port,demo=demo,assets_root=assets_root,host=host)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--port',type=int,default=int(os.environ.get('PORT','8765')));parser.add_argument('--no-open',action='store_true');parser.add_argument('--demo',action='store_true')
    # Compose binds the host port to loopback while bridging to the container.
    parser.add_argument('--host',choices=['127.0.0.1','0.0.0.0'],default='127.0.0.1',help='0.0.0.0 uniquement dans un conteneur dont le port hôte reste local')
    parser.add_argument('--strictPort',action='store_true',help=argparse.SUPPRESS)
    args=parser.parse_args();server=make_server(args.root,port=args.port,demo=args.demo,host=args.host)
    url=f'http://127.0.0.1:{server.server_address[1]}/editor/'
    print(('Éditeur de démonstration — copie isolée : ' if args.demo else 'Éditeur local : ')+url,flush=True)
    if not args.no_open:webbrowser.open(url)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()

if __name__=='__main__':main()
