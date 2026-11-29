"""Independent CSV bundles and their small, canonical mandate catalogue."""
from __future__ import annotations
import csv
import json
import os
import re
import shutil
import tempfile
from contextlib import contextmanager
from datetime import date
from pathlib import Path

TYPE_DIRECTORIES={'presidentiel':'presidentiels','municipal':'municipaux','autre':'autres'}
DEFAULT_COUNTRIES=[{'id':'france','label':'France','code':'FR'}]
DEFAULT_COUNTRY='france'
ID_PATTERN=re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*\Z')
METADATA_FIELDS={'id','type','country','title','person','office','territory','startYear','endYear','assessmentDate','description'}
# Used only for the first bundle in a new project; subsequent bundles copy all
# columns from the default bundle, including any locally added columns.
DEFAULT_HEADERS={
 'Mesures':['ID mesure','Mesure','Thématique','Critère de réussite proposé','Sous-thème','Origine','Nature','Public ou périmètre','Cible exprimée','Valeur cible','Unité','Échéance annoncée','Réserve ou variante','Citation principale','Source et repère','Documents cités'],
 'Bilan':['ID mesure','Verdict','Justification','Limites ou incertitudes','Mesure','Source de bilan 1','Source de bilan 2','Source de bilan 3','Preuves retenues','Source de la promesse','Date d’arrêté','Nature','Source de bilan 4','Source de bilan 5','Source de bilan 6','Thématique principale','Recoupement des sources','Nombre de publications distinctes','Preuve manquante','Recherches effectuées','Verdict initial','Motif de révision','Date du contrôle','Toutes les sources du bilan'],
 'Preuves':['ID preuve','ID mesure','ID source','Fait établi','Date ou période observée','Valeur','Unité','Périmètre','Emplacement','Organisme','Source en ligne','Copie locale','Nature du constat','État de la preuve'],
 'Citations':['ID mesure','ID source','Citation exacte','Mesure','Source','Emplacement','URL de la capture','ID citation'],
 'Sources':['ID source','Titre','Catégorie','Occurrences reliées','Date de capture','URL originale','URL de la capture','Fichier source','Texte de lecture','SHA-256','Édition ou publication','Organisme','Type de copie du bilan','Lien de l’exemplaire alternatif','Copie Google Drive','Accès lors du contrôle','Repère du contrôle','Origine et indépendance','Résumé du contrôle','SHA-256 initial','SHA-256 de la copie transférée','Contrôle de la copie','URL consultée lors du contrôle'],
 'Méthode':['Rubrique','Convention'],
 'Par thématique':['Thématique','ID mesure','Mesure','Lien au thème'],
}

def _id(value):
    if not isinstance(value,str) or len(value)>100 or not ID_PATTERN.fullmatch(value):
        raise ValueError('Identifiant de mandat invalide : utiliser des minuscules, chiffres et tirets simples.')
    return value

def _metadata(raw):
    if not isinstance(raw,dict):raise ValueError('Les métadonnées du mandat doivent être un objet.')
    unknown=set(raw)-METADATA_FIELDS
    if unknown:raise ValueError('Métadonnées inconnues : '+', '.join(sorted(unknown)))
    item={'id':_id(raw.get('id'))}
    if 'country' in raw:item['country']=_id(raw['country'])
    if 'type' in raw:
        if not isinstance(raw['type'],str) or raw['type'] not in TYPE_DIRECTORIES:raise ValueError('Type de mandat invalide : presidentiel, municipal ou autre attendu.')
        item['type']=raw['type']
    for field in ('title','person','office','territory'):
        value=raw.get(field)
        if not isinstance(value,str) or not value.strip() or len(value.strip())>200:raise ValueError('Métadonnée obligatoire (1 à 200 caractères) : '+field)
        item[field]=value.strip()
    for field in ('startYear','endYear'):
        value=raw.get(field)
        if field=='endYear' and value is None:item[field]=None;continue
        if type(value) is not int or not 1000<=value<=3000:raise ValueError('Année invalide : '+field)
        item[field]=value
    if item['endYear'] is not None and item['endYear']<item['startYear']:raise ValueError('La fin du mandat doit suivre son début.')
    for field in ('assessmentDate','description'):
        value=raw.get(field,'')
        if not isinstance(value,str) or len(value)> (10 if field=='assessmentDate' else 4000):raise ValueError('Texte trop long ou invalide : '+field)
        item[field]=value.strip()
    if item['assessmentDate']:
        try:date.fromisoformat(item['assessmentDate'])
        except ValueError:raise ValueError('Date d’arrêté invalide : utiliser YYYY-MM-DD.') from None
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',item['assessmentDate']):raise ValueError('Date d’arrêté invalide : utiliser YYYY-MM-DD.')
    return item

def _safe_path(path):
    if path.is_symlink():raise ValueError('Lien symbolique interdit : '+str(path))

def _countries(raw,default):
    if not isinstance(raw,list) or not raw:raise ValueError('Le catalogue doit contenir au moins un pays.')
    countries=[]
    for item in raw:
        if not isinstance(item,dict) or set(item)!={'id','label','code'}:raise ValueError('Pays invalide : id, label et code attendus.')
        country_id=_id(item['id']);label=item['label'];code=item['code']
        if not isinstance(label,str) or not label.strip() or len(label.strip())>100:raise ValueError('Libellé de pays invalide.')
        if not isinstance(code,str) or not re.fullmatch(r'[A-Z]{2}',code):raise ValueError('Code de pays invalide : deux lettres majuscules attendues.')
        countries.append({'id':country_id,'label':label.strip(),'code':code})
    ids=[item['id'] for item in countries];codes=[item['code'] for item in countries]
    if len(ids)!=len(set(ids)) or len(codes)!=len(set(codes)):raise ValueError('Pays en double dans le catalogue.')
    if default not in ids:raise ValueError('Pays par défaut absent du catalogue.')
    return countries

def catalog(root):
    root=Path(root);folder=root/'mandats';path=folder/'index.json'
    _safe_path(folder);_safe_path(path)
    if not path.exists():return {'version':1,'countries':[dict(item) for item in DEFAULT_COUNTRIES],'defaultCountry':DEFAULT_COUNTRY,'defaultMandat':None,'mandats':[]}
    try:result=json.loads(path.read_text(encoding='utf-8'))
    except (OSError,json.JSONDecodeError) as error:raise ValueError('Catalogue de mandats illisible.') from error
    base={'version','defaultMandat','mandats'}
    if not isinstance(result,dict) or set(result) not in (base,base|{'countries','defaultCountry'}) or type(result['version']) is not int or result['version']!=1 or not isinstance(result['mandats'],list):
        raise ValueError('Catalogue de mandats invalide.')
    default_country=result.get('defaultCountry',DEFAULT_COUNTRY)
    countries=_countries(result.get('countries',DEFAULT_COUNTRIES),default_country)
    items=[_metadata(item) for item in result['mandats']];ids=[item['id'] for item in items]
    for item in items:
        if 'country' in item:
            if item['country'] not in {country['id'] for country in countries}:raise ValueError('Pays inconnu : '+item['country'])
            if 'type' not in item:raise ValueError('Un mandat avec un pays doit préciser son type.')
    if len(ids)!=len(set(ids)):raise ValueError('Identifiant de mandat en double dans le catalogue.')
    if result['defaultMandat'] not in ids and (items or result['defaultMandat'] is not None):raise ValueError('Mandat par défaut absent du catalogue.')
    return {'version':1,'countries':countries,'defaultCountry':default_country,'defaultMandat':result['defaultMandat'],'mandats':items}

def list_mandates(root):return catalog(root)['mandats']

def bundle_relative_path(metadata):
    """Typed storage path; old entries without a type keep their flat path."""
    mandate_id=_id(metadata.get('id'));base=Path('mandats')
    if 'country' in metadata:
        base/= _id(metadata['country'])
        if 'type' not in metadata:raise ValueError('Un mandat avec un pays doit préciser son type.')
    if 'type' not in metadata:return base/mandate_id
    kind=metadata['type']
    if not isinstance(kind,str) or kind not in TYPE_DIRECTORIES:raise ValueError('Type de mandat invalide : presidentiel, municipal ou autre attendu.')
    return base/TYPE_DIRECTORIES[kind]/mandate_id

def resolve(root,mandate_id=None):
    root=Path(root).resolve();index=catalog(root)
    if not (root/'mandats/index.json').exists():
        if mandate_id is not None:raise ValueError('Aucun catalogue de mandats dans ce projet.')
        return root
    mandate_id=index['defaultMandat'] if mandate_id is None else _id(mandate_id)
    metadata=next((item for item in index['mandats'] if item['id']==mandate_id),None)
    if metadata is None:raise ValueError('Mandat inconnu : '+str(mandate_id))
    relative=bundle_relative_path(metadata);bundle=root/relative;ancestor=root
    for part in relative.parts:
        ancestor/=part;_safe_path(ancestor)
    if not bundle.is_dir() or bundle.resolve().parent!=bundle.parent:raise ValueError('Dossier du mandat absent ou invalide : '+mandate_id)
    for relative in ('config.json','data','data/csv','data/input-state.json','data/aliases.json','data/normalized','content','content/mesures','content/sources','documents','.cache'):
        _safe_path(bundle/relative)
    for path in (bundle/'data/csv').glob('*.csv'):_safe_path(path)
    return bundle

def metadata_for_bundle(bundle):
    bundle=Path(bundle).absolute()
    # Match the catalogue path rather than guessing from ancestor names: country
    # IDs may themselves be named "mandats" or resemble a category directory.
    for depth in (2,3,4):
        if len(bundle.parents)<depth:continue
        root=bundle.parents[depth-1]
        if not (root/'mandats/index.json').exists():continue
        item=next((item for item in list_mandates(root) if root/bundle_relative_path(item)==bundle),None)
        if item is not None:return item
    return None

@contextmanager
def _catalog_lock(root):
    import fcntl
    folder=root/'.cache';_safe_path(folder);folder.mkdir(parents=True,exist_ok=True)
    path=folder/'mandates.lock';_safe_path(path)
    with path.open('a') as stream:
        fcntl.flock(stream,fcntl.LOCK_EX)
        try:yield
        finally:fcntl.flock(stream,fcntl.LOCK_UN)

def create_mandate(root,metadata):
    """Create an empty, fully headed bundle; publish its catalogue entry last."""
    import dataset
    root=Path(root).resolve();root.mkdir(parents=True,exist_ok=True);item=_metadata(metadata);item.setdefault('type','autre')
    with _catalog_lock(root):
        index=catalog(root);folder=root/'mandats';_safe_path(folder)
        item.setdefault('country',index['defaultCountry'])
        if item['country'] not in {country['id'] for country in index['countries']}:raise ValueError('Pays inconnu : '+item['country'])
        if not (folder/'index.json').exists() and (root/'data/csv').exists():raise ValueError('Migrer les données existantes dans un mandat avant d’en créer un autre.')
        if item['id'] in {entry['id'] for entry in index['mandats']}:raise ValueError('Identifiant de mandat déjà utilisé : '+item['id'])
        folder.mkdir(parents=True,exist_ok=True);target=root/bundle_relative_path(item)
        ancestor=root
        for part in target.relative_to(root).parts[:-1]:
            ancestor/=part;_safe_path(ancestor)
        target.parent.mkdir(parents=True,exist_ok=True)
        if target.exists() or target.is_symlink():raise ValueError('Dossier de mandat déjà existant : '+item['id'])
        template=resolve(root,index['defaultMandat']) if index['mandats'] else None
        headers={name:dataset._fields(name,[],template) if template else list(DEFAULT_HEADERS[name]) for name in dataset.SHEETS}
        stage=Path(tempfile.mkdtemp(prefix='.new-mandate-',dir=target.parent));published=False
        try:
            (stage/'config.json').write_text(json.dumps({'title':item['title'],'example':False},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
            (stage/'data/csv').mkdir(parents=True)
            for name,(slug,_) in dataset.SHEETS.items():
                with (stage/'data/csv'/f'{slug}.csv').open('w',encoding='utf-8',newline='') as stream:
                    csv.writer(stream,delimiter=';',lineterminator='\n').writerow(headers[name])
            dataset._save(stage,{name:[] for name in dataset.SHEETS},{name:{} for name in dataset.PRIMARY},{name:[] for name in dataset.PRIMARY})
            (stage/'content').mkdir();(stage/'documents').mkdir()
            new_index={'version':1,'countries':index['countries'],'defaultCountry':index['defaultCountry'],'defaultMandat':index['defaultMandat'] or item['id'],'mandats':index['mandats']+[item]}
            os.replace(stage,target);published=True
            dataset._transaction(root,{'mandats/index.json':(json.dumps(new_index,ensure_ascii=False,indent=2)+'\n').encode()})
        except Exception:
            if published:shutil.rmtree(target)
            raise
        finally:
            if stage.exists():shutil.rmtree(stage)
    return item
