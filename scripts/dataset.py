"""Canonical CSV data, exact ID reconciliation and transactional local editing."""
from __future__ import annotations
import copy, csv, hashlib, io, json, re, os, tempfile
from pathlib import Path
from contextlib import contextmanager
from prepare_data import ROOT, SHEETS, ID_PATTERNS, canonical, clean, digest, validate

PRIMARY={'Mesures':'ID mesure','Sources':'ID source','Preuves':'ID preuve'}
KEYS={**PRIMARY,'Bilan':'ID mesure','Citations':'ID citation','Méthode':'Rubrique','Par thématique':'Thématique|ID mesure'}

def _json(path,default):return json.loads(path.read_text(encoding='utf-8')) if path.exists() else copy.deepcopy(default)
def _sha(path):return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None
def _csv_hash(root):return digest(canonical({slug:_sha(root/'data/csv'/f'{slug}.csv') for slug,_ in SHEETS.values()}))
def revision(root=ROOT):
    root=Path(root)
    from mandates import metadata_for_bundle
    return digest(canonical({'csv':_csv_hash(root),'aliases':_sha(root/'data/aliases.json'),'config':_sha(root/'config.json'),'mandate':metadata_for_bundle(root)}))
def _table(table):
    for name,(slug,_) in SHEETS.items():
        if table in (name,slug):return name
    raise ValueError('Table inconnue : '+str(table))
def row_key(name,row):return '|'.join(str(row.get(k) or '') for k in KEYS[name].split('|'))
def _normalize(data):
    result={}
    for name,(_,required) in SHEETS.items():
        result[name]=[]
        for raw in data.get(name,[]):
            row={str(k):None if clean(v) is None else str(clean(v)) for k,v in raw.items()}
            if name=='Citations' and not row.get('ID citation'):row['ID citation']='C-'+digest(canonical(row))[:16]
            result[name].append(row)
        result[name].sort(key=lambda r:(row_key(name,r),canonical(r)))
    return result

def read_csv(root=ROOT):
    root=Path(root);data={}
    for name,(slug,required) in SHEETS.items():
        path=root/'data/csv'/f'{slug}.csv'
        if not path.exists():raise ValueError(f'CSV absent : {path.name}. Restaurer le fichier CSV manquant.')
        with path.open(encoding='utf-8-sig',newline='') as f:
            reader=csv.DictReader(f,delimiter=';');heads=reader.fieldnames or []
            if len(heads)!=len(set(heads)) or not all(k in heads for k in required):raise ValueError(f'{slug} : colonnes manquantes ou en double')
            rows=[]
            for row in reader:
                if None in row or any(v is None for v in row.values()):raise ValueError(f'{slug} : nombre de colonnes incohérent (vérifier les guillemets CSV)')
                if any(v.strip() for v in row.values()):rows.append(row)
            data[name]=rows
    return _normalize(data)

def _fields(name,rows,root=None):
    fields=list(SHEETS[name][1])
    if root is not None:
        path=Path(root)/'data/csv'/f'{SHEETS[name][0]}.csv'
        if path.is_file():
            with path.open(encoding='utf-8-sig',newline='') as stream:
                for field in next(csv.reader(stream,delimiter=';'),[]):
                    if field not in fields:fields.append(field)
    for r in rows:
        for k in r:
            if k not in fields:fields.append(k)
    return fields

def _csv_bytes(data,root=None):
    files={}
    for name,(slug,_) in SHEETS.items():
        stream=io.StringIO(newline='');fields=_fields(name,data[name],root);writer=csv.DictWriter(stream,fieldnames=fields,delimiter=';',lineterminator='\n')
        writer.writeheader();writer.writerows(data[name]);files[f'data/csv/{slug}.csv']=stream.getvalue().encode('utf-8')
    return files

def _signature(name,row):
    omit={KEYS[name]}
    return digest(canonical({k:v for k,v in row.items() if k not in omit and v is not None}))
def _snapshot(data):return {name:{row_key(name,r):_signature(name,r) for r in rows} for name,rows in data.items()}

def _baseline(root):
    state=_json(root/'data/input-state.json',{})
    if 'rows' in state:return state
    data={name:_json(root/'data/normalized'/f'{slug}.json',[]) for name,(slug,_) in SHEETS.items()}
    state['rows']=_snapshot(_normalize(data));state.setdefault('retired',{});return state

def _check_rows(data):
    for name,rows in data.items():
        seen=set()
        for r in rows:
            key=row_key(name,r)
            if not key or key in seen:raise ValueError(f'{name} : clé absente ou en double : {key}')
            seen.add(key)
            for field,pattern in ID_PATTERNS.items():
                if field in r and not re.fullmatch(pattern,r[field] or ''):raise ValueError(f'{name} : {field} invalide : {r[field]}')
            if name=='Mesures' and not r.get('Mesure'):raise ValueError('Mesures : intitulé absent')
            if name=='Sources' and not r.get('Titre'):raise ValueError('Sources : titre absent')
    validate(data)

def reconcile(data,baseline,aliases):
    """Match only unique exact non-key signatures among removed and added IDs."""
    data=_normalize(copy.deepcopy(data));aliases=copy.deepcopy(aliases)
    before=baseline.get('rows',{});retired=copy.deepcopy(baseline.get('retired',{}));new_maps={}
    # Check all stable IDs before rewriting references.
    for name,field in PRIMARY.items():
        current={r[field]:r for r in data[name]}
        if len(current)!=len(data[name]):raise ValueError(f'{name} : {field} en double')
        previous=before.get(name,{})
        added=current.keys()-previous.keys();removed=previous.keys()-current.keys()
        forbidden=set(retired.get(name,[]))|set(aliases.get(name,{}))
        if added&forbidden:raise ValueError(f'{name} : identifiant historique réutilisé : {sorted(added&forbidden)}')
        old_by={};new_by={}
        for key in removed:old_by.setdefault(previous[key],[]).append(key)
        for key in added:new_by.setdefault(_signature(name,current[key]),[]).append(key)
        mapping={}
        for sig in old_by.keys()&new_by.keys():
            if len(old_by[sig])!=1 or len(new_by[sig])!=1:raise ValueError(f'{name} : renommage ambigu, plusieurs lignes identiques ; conserver les identifiants ou préciser la modification')
            mapping[old_by[sig][0]]=new_by[sig][0]
        new_maps[name]=mapping
        aliases.setdefault(name,{}).update(mapping)
        # Flatten chains, preserving old bookmarks and document folders.
        for old,target in list(aliases[name].items()):
            visited={old}
            while target in aliases[name]:
                if target in visited:raise ValueError('Cycle dans les alias')
                visited.add(target);target=aliases[name][target]
            aliases[name][old]=target
        retired[name]=sorted(set(retired.get(name,[]))|removed)
    replacements={old:new for mapping in aliases.values() for old,new in mapping.items()}
    for name,rows in data.items():
        for row in rows:
            for field in ('ID mesure','ID source','ID preuve'):
                if field in row and not (name in PRIMARY and PRIMARY[name]==field):row[field]=replacements.get(row[field],row[field])
            if name=='Bilan':
                for field,value in list(row.items()):
                    if value and (field=='Preuves retenues' or field.startswith('Source de bilan') or field=='Toutes les sources du bilan'):
                        row[field]=re.sub(r'(?<![\w-])(?:P|SRC)-\d+(?![\w-])',lambda m:replacements.get(m[0],m[0]),value)
    data=_normalize(data);_check_rows(data)
    after=_snapshot(data);changes={}
    for name in SHEETS:
        old=before.get(name,{});new=after[name];rename=new_maps.get(name,{})
        changes[SHEETS[name][0]]={'added':sorted(new.keys()-old.keys()-set(rename.values())),
          'deleted':sorted(old.keys()-new.keys()-set(rename)),
          'modified':sorted(k for k in new.keys()&old.keys() if new[k]!=old[k]),
          'renamed':rename,'unchanged':sum(new[k]==old[k] for k in new.keys()&old.keys())}
    return data,aliases,changes,retired

@contextmanager
def _lock(root):
    import fcntl
    folder=root/'.cache';folder.mkdir(parents=True,exist_ok=True)
    with (folder/'dataset.lock').open('a') as file:
        fcntl.flock(file,fcntl.LOCK_EX)
        try:yield
        finally:fcntl.flock(file,fcntl.LOCK_UN)

def _transaction(root,files):
    """Pre-stage all bytes, then replace; restore prior contents on an I/O failure."""
    backup={};staged={}
    try:
        for name,blob in files.items():
            target=root/name;old=target.read_bytes() if target.exists() else None
            if old==blob:continue
            backup[name]=old;target.parent.mkdir(parents=True,exist_ok=True)
            fd,path=tempfile.mkstemp(prefix=target.name+'.',suffix='.tmp',dir=target.parent)
            with os.fdopen(fd,'wb') as f:f.write(blob)
            staged[name]=Path(path)
        for name,path in staged.items():os.replace(path,root/name)
    except Exception:
        for name,old in backup.items():
            if old is None:(root/name).unlink(missing_ok=True)
            else:(root/name).write_bytes(old)
        raise
    finally:
        for path in staged.values():path.unlink(missing_ok=True)

def _plan(root):
    baseline=_baseline(root)
    return reconcile(read_csv(root),baseline,_json(root/'data/aliases.json',{}))

def _save(root,data,aliases,retired):
    files=_csv_bytes(data,root)
    state={'version':2,
           'csvSha256':digest(canonical({slug:hashlib.sha256(files[f'data/csv/{slug}.csv']).hexdigest() for slug,_ in SHEETS.values()})),
           'rows':_snapshot(data),'retired':retired}
    files['data/input-state.json']=(json.dumps(state,ensure_ascii=False,indent=2)+'\n').encode()
    files['data/aliases.json']=(json.dumps(aliases,ensure_ascii=False,indent=2)+'\n').encode()
    _transaction(root,files)

def sync(root=ROOT):
    root=Path(root)
    with _lock(root):
        data,aliases,changes,retired=_plan(root);_save(root,data,aliases,retired)
        return {'applied':True,'revision':revision(root),'changes':changes,'aliases':aliases}

def schema(root=ROOT):
    root=Path(root);data=_plan(root)[0]
    return {'revision':revision(root),'tables':{slug:{'name':name,'key':KEYS[name],'fields':_fields(name,data[name],root),'required':required} for name,(slug,required) in SHEETS.items()}}
def get_rows(table,query='',limit=50,root=ROOT):
    root=Path(root);name=_table(table);rows=_plan(root)[0][name];query=query.casefold()
    selected=[r for r in rows if query in canonical(r).casefold()]
    return {'table':SHEETS[name][0],'rows':selected[:max(0,min(int(limit),500))],'total':len(selected),'revision':revision(root)}

def apply_operations(operations,apply=False,expected_revision=None,root=ROOT):
    root=Path(root)
    with _lock(root):
        rev=revision(root)
        if expected_revision is not None and rev!=expected_revision:raise ValueError('Révision périmée : relire les données avant de modifier.')
        data,aliases,pending,retired=_plan(root);base={'rows':_snapshot(data),'retired':retired}
        for op in operations:
            name=_table(op['table']);rows=data[name];action=op['action'];key=op.get('id')
            if action=='add':
                row=copy.deepcopy(op['row']);known=set(_fields(name,rows,root))
                if set(row)-known:raise ValueError(f'{name} : colonnes inconnues : {sorted(set(row)-known)}')
                rows.append(row)
            else:
                found=[r for r in rows if row_key(name,r)==key]
                if len(found)!=1:raise ValueError(f'{name} : clé introuvable ou ambiguë : {key}')
                row=found[0]
                if action=='update':
                    changes=op['changes'];known=set(_fields(name,rows,root))
                    if set(changes)-known:raise ValueError(f'{name} : colonnes inconnues : {sorted(set(changes)-known)}')
                    row.update(changes)
                elif action=='delete':
                    rows.remove(row)
                    if op.get('cascade'):
                        if name!='Mesures':raise ValueError('Suppression en cascade disponible uniquement pour les mesures.')
                        for child in ('Bilan','Preuves','Citations','Par thématique'):data[child]=[r for r in data[child] if r.get('ID mesure')!=key]
                else:raise ValueError('Action inconnue : '+str(action))
        data,aliases,changes,retired=reconcile(data,base,aliases)
        if apply:_save(root,data,aliases,retired)
        return {'applied':bool(apply),'revision':revision(root),'changes':changes,'aliases':aliases,'pending_input_changes':pending}
