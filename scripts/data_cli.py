#!/usr/bin/env python3
"""Edit validated CSV tables inside an explicitly selected mandate."""
import argparse,json
from pathlib import Path
import dataset
import mandates

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--root',type=Path,default=dataset.ROOT)
    ap.add_argument('--mandat',help='Identifiant du mandat ; placé avant la commande')
    commands=ap.add_subparsers(dest='command',required=True)
    commands.add_parser('list',aliases=['liste'],help='Lister les mandats du catalogue')
    create=commands.add_parser('create',help='Créer un mandat vide à partir de métadonnées JSON');create.add_argument('--metadata',type=Path,required=True)
    commands.add_parser('sync',help='Synchroniser les CSV et reconnaître les renommages exacts')
    commands.add_parser('schema',help='Lister tables, colonnes et clés')
    commands.add_parser('revision',help='Empreinte pour éviter une écriture concurrente')
    show=commands.add_parser('show');show.add_argument('table');show.add_argument('--query',default='');show.add_argument('--limit',type=int,default=50)
    edit=commands.add_parser('edit');edit.add_argument('--operations',required=True,type=Path);edit.add_argument('--apply',action='store_true');edit.add_argument('--expected-revision')
    a=ap.parse_args()
    if a.command in ('list','liste'):result=mandates.catalog(a.root)
    elif a.command=='create':result=mandates.create_mandate(a.root,json.loads(a.metadata.read_text(encoding='utf-8')))
    elif a.command=='sync' and a.mandat is None and mandates.list_mandates(a.root):
        result={'mandats':{item['id']:dataset.sync(mandates.resolve(a.root,item['id'])) for item in mandates.list_mandates(a.root)}}
    else:
        root=mandates.resolve(a.root,a.mandat)
        if a.command=='sync':result=dataset.sync(root)
        elif a.command=='schema':result=dataset.schema(root)
        elif a.command=='revision':result={'revision':dataset.revision(root)}
        elif a.command=='show':result=dataset.get_rows(a.table,a.query,a.limit,root=root)
        elif a.command=='edit':
            if a.apply and a.mandat is None and mandates.list_mandates(a.root):raise ValueError('Préciser --mandat avant une modification avec --apply.')
            operations=json.loads(a.operations.read_text(encoding='utf-8'))
            result=dataset.apply_operations(operations,apply=a.apply,expected_revision=a.expected_revision,root=root)
        metadata=mandates.metadata_for_bundle(root)
        if metadata:result['mandateId']=metadata['id']
    print(json.dumps(result,ensure_ascii=False,indent=2))
if __name__=='__main__':
    try:main()
    except (ValueError,KeyError) as error:raise SystemExit(str(error))
