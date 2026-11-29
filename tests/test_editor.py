"""HTTP integration tests for the local editor, using only temporary fixtures."""
from __future__ import annotations
import copy
import http.client
import io
import json
import sys
import tempfile
import threading
import unittest
import urllib.parse
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import dataset as ds
import editor_server
import mandates



def fixture(root):
    (root/'config.json').write_text(json.dumps({'title':'Données de test','example':False}))
    rows={
      'Mesures':[
        {'ID mesure':'M-001','Mesure':'Élargir la télémédecine','Thématique':'Santé'},
        {'ID mesure':'M-002','Mesure':'Développer les écoles','Thématique':'Éducation'}],
      'Sources':[{'ID source':'SRC-001','Titre':'Une source partagée'},{'ID source':'SRC-002','Titre':'Une seconde source'}],
      'Preuves':[
        {'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001','Fait établi':'Texte; avec "guillemets"\net deux lignes.'},
        {'ID preuve':'P-002','ID mesure':'M-002','ID source':'SRC-001','Fait établi':'Une preuve de la seconde mesure'}],
      'Bilan':[
        {'ID mesure':'M-001','Verdict':'Tenu','Justification':'Une justification','Limites ou incertitudes':'Une réserve','Preuves retenues':'P-001','Toutes les sources du bilan':'SRC-001'},
        {'ID mesure':'M-002','Verdict':'Partiellement tenu','Justification':'Autre justification','Limites ou incertitudes':None,'Preuves retenues':'P-002','Toutes les sources du bilan':'SRC-001'}],
      'Citations':[
        {'ID mesure':'M-001','ID source':'SRC-001','Citation exacte':'Une citation'},
        {'ID mesure':'M-002','ID source':'SRC-001','Citation exacte':'Une autre citation'}],
      'Méthode':[{'Rubrique':'Périmètre','Convention':'Conserver les réserves.'}],
      'Par thématique':[{'Thématique':'Santé','ID mesure':'M-001'},{'Thématique':'Éducation','ID mesure':'M-002'}]}
    ds._save(root,ds._normalize(rows),{name:{} for name in ds.PRIMARY},{name:[] for name in ds.PRIMARY})
    return rows


class EditorHTTPTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
        self.data=fixture(self.root)
        self.assets=self.root/'editor-assets';self.assets.mkdir();(self.assets/'index.html').write_text('<!doctype html><title>Test editor</title>')
        self.server=editor_server.make_server(self.root,port=0,assets_root=self.assets)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
        self.addCleanup(self.close_server)
        self.port=self.server.server_address[1];self.origin=f'http://127.0.0.1:{self.port}'
        self.token=self.state()['token']

    def close_server(self):
        self.server.shutdown();self.server.server_close();self.thread.join(timeout=3)

    def request(self,method,path,payload=None,headers=None,raw=None,scoped=True):
        if scoped and getattr(self,'mandate',None) and path.startswith('/api/') and not path.startswith('/api/mandats') and 'mandat=' not in path:
            path+=('&' if '?' in path else '?')+urllib.parse.urlencode({'mandat':self.mandate})
        body=raw if raw is not None else (json.dumps(payload,ensure_ascii=False).encode() if payload is not None else None)
        defaults={}
        if method=='POST':
            defaults={'Origin':self.origin,'X-Clair-Token':getattr(self,'token',''),'Content-Type':'application/json'}
        defaults.update(headers or {})
        connection=http.client.HTTPConnection('127.0.0.1',self.port,timeout=15)
        try:
            connection.request(method,path,body=body,headers=defaults)
            response=connection.getresponse();blob=response.read();status=response.status;ctype=response.getheader('Content-Type','')
            return status,json.loads(blob) if 'application/json' in ctype else blob
        finally:connection.close()

    def ok(self,method,path,payload=None,**kwargs):
        status,result=self.request(method,path,payload,**kwargs);self.assertEqual(status,200,result);return result

    def state(self):return self.ok('GET','/api/state')

    def rows(self,table='mesures',**params):
        if 'query' in params:params['q']=params.pop('query')
        return self.ok('GET','/api/rows?'+urllib.parse.urlencode({'table':table,**params}))

    def preview(self,operations):
        return self.ok('POST','/api/preview',{'operations':operations,'expected_revision':self.state()['revision']})

    def apply(self,preview):return self.ok('POST','/api/apply',{'preview_id':preview['preview_id']})

    def protected_files(self):
        return {str(p.relative_to(self.root)):p.read_bytes() for p in self.root.rglob('*') if p.is_file() and '.cache' not in p.parts}

    def update(self,id,title):return [{'action':'update','table':'mesures','id':id,'changes':{'Mesure':title}}]

    def test_state_pagination_and_accent_insensitive_search(self):
        state=self.state();self.assertEqual(len(state['tables']),7);self.assertFalse(state['demo']);self.assertEqual(state['tables']['mesures']['count'],2)
        first=self.rows(page=1,page_size=1);second=self.rows(page=2,page_size=1)
        self.assertEqual(first['total'],2);self.assertEqual(len(first['rows']),1);self.assertNotEqual(first['rows'][0]['ID mesure'],second['rows'][0]['ID mesure'])
        match=self.rows(query='TELEMEDECINE');self.assertEqual(match['total'],1);self.assertEqual(match['rows'][0]['ID mesure'],'M-001')
        self.assertEqual(self.rows(query='introuvable')['total'],0)

    def test_add_update_delete_preview_is_read_only(self):
        before=self.protected_files();rev=self.state()['revision']
        preview=self.preview([{'action':'add','table':'mesures','row':{'ID mesure':'M-003','Mesure':'Une troisième mesure','Thématique':'Santé'}}])
        self.assertEqual(preview['revision'],rev);self.assertEqual(before,self.protected_files());self.assertEqual(preview['changes']['mesures']['added'],['M-003'])
        applied=self.apply(preview);self.assertTrue(applied['generated']);self.assertEqual(self.rows(query='M-003')['total'],1)
        generated=json.loads((self.root/'data/normalized/mesures.json').read_text())
        self.assertTrue(any(r['ID mesure']=='M-003' for r in generated))
        self.assertIn('Une troisième mesure',(self.root/'content/mesures/M-003.md').read_text())
        preview=self.preview(self.update('M-003','Une mesure corrigée'));self.apply(preview)
        self.assertEqual(self.rows(query='corrigee')['rows'][0]['Mesure'],'Une mesure corrigée')
        self.apply(self.preview([{'action':'delete','table':'mesures','id':'M-003'}]));self.assertEqual(self.rows(query='M-003')['total'],0)

    def test_preview_cannot_be_replaced_by_tampered_operations(self):
        preview=self.preview(self.update('M-001','Titre approuvé'))
        status,result=self.request('POST','/api/apply',{'preview_id':preview['preview_id'],'operations':self.update('M-001','Titre injecté'),'expected_revision':'autre'})
        if status==400:self.apply(preview)
        else:self.assertEqual(status,200,result)
        self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Titre approuvé')
        status,_=self.request('POST','/api/apply',{'preview_id':preview['preview_id']});self.assertNotEqual(status,200)
        status,_=self.request('POST','/api/apply',{'preview_id':'preview-inconnu'});self.assertNotEqual(status,200)

    def test_expired_preview_cannot_be_applied(self):
        preview=self.preview(self.update('M-001','Texte expiré'));before=self.protected_files()
        self.server.repository.service(getattr(self,'mandate',None)).previews[preview['preview_id']]['expires_at']=0
        status,result=self.request('POST','/api/apply',{'preview_id':preview['preview_id']})
        self.assertEqual(status,409,result);self.assertEqual(result['code'],'preview_expired');self.assertEqual(before,self.protected_files())

    def test_generation_failure_reports_saved_data_without_claiming_generated_success(self):
        from unittest.mock import patch
        preview=self.preview(self.update('M-001','Texte enregistré'))
        with patch.object(editor_server.prepare_data,'generate',side_effect=ValueError('Erreur de génération simulée')):
            result=self.apply(preview)
        self.assertTrue(result['applied']);self.assertFalse(result['generated']);self.assertIn('enregistrées',result['generation_error'])
        self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Texte enregistré')

    def test_stale_revision_rejects_preview_and_apply(self):
        preview=self.preview(self.update('M-001','Modification ancienne'))
        self.apply(self.preview(self.update('M-002','Modification concurrente')))
        before=self.protected_files()
        status,_=self.request('POST','/api/apply',{'preview_id':preview['preview_id']});self.assertEqual(status,409)
        status,_=self.request('POST','/api/preview',{'operations':self.update('M-001','Autre texte'),'expected_revision':preview['revision']});self.assertEqual(status,409)
        self.assertEqual(before,self.protected_files())

    def test_exact_identifier_rename_repairs_foreign_keys(self):
        preview=self.preview([{'action':'update','table':'mesures','id':'M-001','changes':{'ID mesure':'M-009'}}])
        self.assertEqual(preview['changes']['mesures']['renamed'],{'M-001':'M-009'});self.apply(preview)
        for name in ('bilans','preuves','citations','thematiques'):
            rows=self.rows(name,page_size=100)['rows']
            self.assertTrue(any(r.get('ID mesure')=='M-009' for r in rows),name)
            self.assertFalse(any(r.get('ID mesure')=='M-001' for r in rows),name)
        aliases=json.loads((self.root/'data/aliases.json').read_text());self.assertEqual(aliases['Mesures']['M-001'],'M-009')

    def test_delete_cascade_requires_opt_in_and_preserves_shared_sources(self):
        before=self.protected_files()
        status,_=self.request('POST','/api/preview',{'operations':[{'action':'delete','table':'mesures','id':'M-001'}],'expected_revision':self.state()['revision']});self.assertEqual(status,400)
        self.assertEqual(before,self.protected_files())
        preview=self.preview([{'action':'delete','table':'mesures','id':'M-001','cascade':True}]);self.apply(preview)
        self.assertEqual(self.rows('sources')['total'],2)
        proof=self.rows('preuves')['rows'];self.assertEqual(len(proof),1);self.assertEqual(proof[0]['ID mesure'],'M-002');self.assertEqual(proof[0]['ID source'],'SRC-001')
        for name in ('bilans','citations','thematiques'):self.assertEqual(self.rows(name)['total'],1)

    def test_csv_zip_export_keeps_multiline_values_and_excludes_drafts(self):
        self.preview(self.update('M-001','Brouillon non appliqué'))
        archive=zipfile.ZipFile(io.BytesIO(self.ok('GET','/api/export.csv.zip')))
        self.assertEqual(len(archive.namelist()),7)
        import csv
        rows=list(csv.DictReader(io.StringIO(archive.read('preuves.csv').decode('utf-8-sig')),delimiter=';'))
        self.assertEqual(rows[0]['Fait établi'],self.data['Preuves'][0]['Fait établi'])
        rows=list(csv.DictReader(io.StringIO(archive.read('mesures.csv').decode('utf-8-sig')),delimiter=';'))
        self.assertEqual(rows[0]['Mesure'],self.data['Mesures'][0]['Mesure'])

    def test_removed_workbook_routes_are_not_available(self):
        for method,path in [('GET','/api/export.xlsx'),('POST','/api/import-preview?filename=anything.xlsx')]:
            status,result=self.request(method,path,payload={} if method=='POST' else None)
            self.assertEqual(status,404,result)

    def test_host_origin_token_and_path_boundaries(self):
        status,_=self.request('GET','/api/state',headers={'Host':'attacker.example'});self.assertEqual(status,403)
        payload={'operations':self.update('M-001','Titre malveillant'),'expected_revision':self.state()['revision']}
        for headers in ({'Origin':'https://attacker.example'},{'Origin':'null'},{'X-Clair-Token':'incorrect'},{'X-Clair-Token':''}):
            status,_=self.request('POST','/api/preview',payload,headers=headers);self.assertEqual(status,403,headers)
        for path in ('/../config.json','/%2e%2e/config.json','/data/csv/mesures.csv','/api/export.xlsx?path=../../config.json'):
            status,_=self.request('GET',path);self.assertIn(status,(400,403,404),path)
        self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],self.data['Mesures'][0]['Mesure'])

    def test_demo_applies_only_to_its_disposable_copy(self):
        original=self.protected_files();demo=editor_server.make_server(self.root,port=0,demo=True,assets_root=self.assets)
        thread=threading.Thread(target=demo.serve_forever,daemon=True);thread.start()
        port=self.port;token=self.token;origin=self.origin
        try:
            self.port=demo.server_address[1];self.origin=f'http://127.0.0.1:{self.port}';state=self.state();self.token=state['token'];self.assertTrue(state['demo'])
            self.apply(self.preview(self.update('M-001','Texte de démonstration')))
            self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Texte de démonstration')
            self.assertEqual(original,self.protected_files())
        finally:
            self.port=port;self.token=token;self.origin=origin;demo.shutdown();demo.server_close();thread.join(timeout=3)


class MultiMandateHTTPTests(unittest.TestCase):
    request=EditorHTTPTests.request
    ok=EditorHTTPTests.ok
    state=EditorHTTPTests.state
    rows=EditorHTTPTests.rows
    preview=EditorHTTPTests.preview
    apply=EditorHTTPTests.apply
    update=EditorHTTPTests.update
    close_server=EditorHTTPTests.close_server
    protected_files=EditorHTTPTests.protected_files

    def metadata(self,id):return {'id':id,'country':'france','type':'presidentiel' if id=='mandat-a' else 'municipal','title':id.title(),'person':'Personne '+id,'office':'Mairie','territory':'Ville de test','startYear':2020,'endYear':2026,'assessmentDate':'','description':''}

    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
        for id in ('mandat-a','mandat-b'):
            mandates.create_mandate(self.root,self.metadata(id));bundle=mandates.resolve(self.root,id);fixture(bundle)
            (bundle/'documents'/'note.txt').write_text('Document propre à '+id)
        self.mandate='mandat-a';self.assets=self.root/'editor-assets';self.assets.mkdir();(self.assets/'index.html').write_text('<!doctype html><title>Test editor</title>')
        self.server=editor_server.make_server(self.root,port=0,assets_root=self.assets);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start();self.addCleanup(self.close_server)
        self.port=self.server.server_address[1];self.origin=f'http://127.0.0.1:{self.port}';self.token=self.ok('GET','/api/mandats')['token']

    def test_catalog_and_explicit_selection(self):
        catalog=self.ok('GET','/api/mandats');self.assertEqual(len(catalog['mandats']),2);self.assertEqual(catalog['defaultMandat'],'mandat-a')
        self.assertEqual([item['type'] for item in catalog['mandats']],['presidentiel','municipal'])
        self.assertEqual(catalog['countries'],[{'id':'france','label':'France','code':'FR'}]);self.assertEqual(catalog['defaultCountry'],'france')
        status,result=self.request('GET','/api/state',scoped=False);self.assertEqual(status,400,result);self.assertEqual(result['code'],'mandat_required')
        for value in ('../mandat-a','mandat-inconnu','/tmp','mandat-a/../../'):
            status,_=self.request('GET','/api/state?'+urllib.parse.urlencode({'mandat':value}));self.assertEqual(status,400)
        status,_=self.request('GET','/api/state?mandat=mandat-a&mandat=mandat-b');self.assertEqual(status,400)
        self.assertEqual(self.state()['mandat'],'mandat-a')

    def test_two_tabs_same_measure_id_keep_data_and_previews_isolated(self):
        a=self.preview(self.update('M-001','Titre réservé au mandat A'))
        self.mandate='mandat-b';b=self.preview(self.update('M-001','Titre réservé au mandat B'))
        status,result=self.request('POST','/api/apply',{'preview_id':a['preview_id']});self.assertEqual(status,409);self.assertEqual(result['code'],'preview_expired')
        self.apply(b);self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Titre réservé au mandat B')
        self.mandate='mandat-a';self.apply(a);self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Titre réservé au mandat A')
        self.mandate='mandat-b';self.assertEqual(self.rows(query='M-001')['rows'][0]['Mesure'],'Titre réservé au mandat B')
        self.assertNotEqual(self.server.repository.service('mandat-a'),self.server.repository.service('mandat-b'))

    def test_create_empty_mandate_then_add_first_measure_keeps_all_headers(self):
        payload={**self.metadata('mandat-nouveau'),'endYear':None,'description':'Un nouveau périmètre'}
        created=self.ok('POST','/api/mandats',payload);self.assertTrue(created['created']);self.assertEqual(created['mandat']['id'],'mandat-nouveau');self.assertEqual(created['mandat']['type'],'municipal');self.assertEqual(created['mandat']['country'],'france')
        self.assertTrue((self.root/'mandats/france/municipaux/mandat-nouveau/data/csv/mesures.csv').is_file())
        self.mandate='mandat-nouveau';state=self.state();self.assertEqual(len(state['tables']),7);self.assertTrue(all(t['count']==0 for t in state['tables'].values()))
        self.assertIn('Sous-thème',state['tables']['mesures']['fields']);self.assertEqual(state['tables']['mesures']['suggested_id'],'M-001')
        self.apply(self.preview([{'action':'add','table':'mesures','row':{'ID mesure':'M-001','Mesure':'Première mesure','Thématique':'Habitat','Sous-thème':'Logement'}}]))
        self.assertEqual(self.rows()['rows'][0]['Sous-thème'],'Logement');self.assertIn('URL originale',self.state()['tables']['sources']['fields'])
        self.mandate='mandat-a';self.assertEqual(self.rows()['total'],2)
        status,_=self.request('POST','/api/mandats',payload);self.assertEqual(status,400)

    def test_reclassification_resolves_new_folder_and_invalidates_old_preview(self):
        preview=self.preview(self.update('M-001','Ancien aperçu'))
        source=mandates.resolve(self.root,'mandat-a');old_service=self.server.repository.service('mandat-a')
        catalogue=mandates.catalog(self.root);catalogue['mandats'][0]['type']='autre'
        destination=self.root/mandates.bundle_relative_path(catalogue['mandats'][0]);destination.parent.mkdir(parents=True,exist_ok=True);source.rename(destination)
        (self.root/'mandats/index.json').write_text(json.dumps(catalogue))
        self.assertEqual(self.state()['tables']['mesures']['count'],2)
        self.assertNotEqual(self.server.repository.service('mandat-a'),old_service)
        self.assertEqual(self.server.repository.service('mandat-a').root,destination)
        status,result=self.request('POST','/api/apply',{'preview_id':preview['preview_id']})
        self.assertEqual(status,409);self.assertEqual(result['code'],'preview_expired')

    def test_legacy_catalogue_is_preserved_in_demo(self):
        bundle=mandates.resolve(self.root,'mandat-a');flat=self.root/'mandats/mandat-a';bundle.rename(flat)
        index=mandates.catalog(self.root);del index['mandats'][0]['type'];del index['mandats'][0]['country'];(self.root/'mandats/index.json').write_text(json.dumps(index))
        original=self.protected_files();demo=editor_server.make_server(self.root,port=0,demo=True,assets_root=self.assets)
        try:
            self.assertEqual(demo.repository.service('mandat-a').root,demo.repository.root/'mandats/mandat-a')
            self.assertNotIn('type',demo.repository.catalog()['mandats'][0])
            self.assertEqual(demo.repository.service('mandat-a').state()['tables']['mesures']['count'],2)
            self.assertEqual(original,self.protected_files())
        finally:demo.server_close()

    def test_metadata_changes_invalidate_only_the_corresponding_mandate(self):
        a=self.preview(self.update('M-001','Aperçu A'));self.mandate='mandat-b';b=self.preview(self.update('M-001','Aperçu B'))
        index=mandates.catalog(self.root);index['mandats'][0]['description']='Périmètre révisé';(self.root/'mandats/index.json').write_text(json.dumps(index))
        self.apply(b);self.mandate='mandat-a';status,result=self.request('POST','/api/apply',{'preview_id':a['preview_id']});self.assertEqual(status,409);self.assertEqual(result['code'],'stale_revision')

    def test_catalog_creation_checks_origin_token_and_id(self):
        for headers in ({'Origin':'https://example.org'},{'X-Clair-Token':'bad'}):
            status,_=self.request('POST','/api/mandats',self.metadata('nouveau'),headers=headers);self.assertEqual(status,403)
        status,_=self.request('POST','/api/mandats',self.metadata('../escape'));self.assertEqual(status,400)
        self.assertEqual(len(self.ok('GET','/api/mandats')['mandats']),2)

    def test_external_identifier_rename_projects_reads_then_syncs_without_cli(self):
        bundle=mandates.resolve(self.root,'mandat-a');other=mandates.resolve(self.root,'mandat-b')
        other_before={str(path.relative_to(other)):path.read_bytes() for path in other.rglob('*') if path.is_file() and '.cache' not in path.parts}
        rows=ds.read_csv(bundle);rows['Mesures'][0]['ID mesure']='M-099'
        (bundle/'data/csv/mesures.csv').write_bytes(ds._csv_bytes(rows,bundle)['data/csv/mesures.csv'])
        before=self.protected_files();state=self.state()
        self.assertTrue(state['sync_required']);self.assertEqual(state['pending_input_changes']['mesures']['renamed'],{'M-001':'M-099'})
        self.assertEqual(self.rows(query='M-099')['rows'][0]['ID mesure'],'M-099')
        related=self.ok('GET','/api/related?table=mesures&id=M-099')['tables']
        for table in ('bilans','preuves','citations','thematiques'):
            self.assertEqual(related[table]['count'],1);self.assertEqual(related[table]['rows'][0]['ID mesure'],'M-099')
        self.assertEqual(ds.read_csv(bundle)['Preuves'][0]['ID mesure'],'M-001')
        status,error=self.request('GET','/api/export.csv.zip');self.assertEqual(status,409);self.assertEqual(error['code'],'sync_required')
        self.assertEqual(before,self.protected_files())
        preview=self.preview([]);self.assertEqual(preview['type'],'sync');self.assertEqual(preview['revision'],state['revision'])
        self.assertEqual(preview['pending_input_changes']['mesures']['renamed'],{'M-001':'M-099'})
        proof=next(detail for detail in preview['details'] if detail['table']=='preuves' and detail['id']=='P-001')
        self.assertIn({'field':'ID mesure','before':'M-001','after':'M-099'},proof['fields'])
        self.assertEqual(before,self.protected_files());self.apply(preview)
        self.assertFalse(self.state()['sync_required']);self.assertEqual(ds.read_csv(bundle)['Preuves'][0]['ID mesure'],'M-099')
        self.assertEqual(json.loads((bundle/'data/aliases.json').read_text())['Mesures']['M-001'],'M-099')
        self.assertTrue(self.ok('GET','/api/export.csv.zip').startswith(b'PK'))
        self.assertEqual(other_before,{str(path.relative_to(other)):path.read_bytes() for path in other.rglob('*') if path.is_file() and '.cache' not in path.parts})

    def test_sync_preview_still_checks_real_revision_and_can_include_an_edit(self):
        bundle=mandates.resolve(self.root,'mandat-a');rows=ds.read_csv(bundle);rows['Mesures'][0]['ID mesure']='M-099'
        (bundle/'data/csv/mesures.csv').write_bytes(ds._csv_bytes(rows,bundle)['data/csv/mesures.csv'])
        pending=self.preview([]);edit=self.preview(self.update('M-099','Intitulé complété après rapprochement'));self.apply(edit)
        status,result=self.request('POST','/api/apply',{'preview_id':pending['preview_id']});self.assertEqual(status,409);self.assertEqual(result['code'],'stale_revision')
        self.assertEqual(self.rows(query='M-099')['rows'][0]['Mesure'],'Intitulé complété après rapprochement')
        self.assertFalse(self.state()['sync_required'])
        status,result=self.request('POST','/api/preview',{'operations':[],'expected_revision':self.state()['revision']});self.assertEqual(status,400);self.assertEqual(result['code'],'nothing_to_sync')

    def test_demo_copies_all_mandates_documents_and_catalog_without_touching_original(self):
        original=self.protected_files();demo=editor_server.make_server(self.root,port=0,demo=True,assets_root=self.assets);thread=threading.Thread(target=demo.serve_forever,daemon=True);thread.start()
        port,token,origin=self.port,self.token,self.origin
        try:
            self.port=demo.server_address[1];self.origin=f'http://127.0.0.1:{self.port}';catalog=self.ok('GET','/api/mandats');self.token=catalog['token'];self.assertTrue(catalog['demo']);self.assertEqual(len(catalog['mandats']),2)
            for id in ('mandat-a','mandat-b'):
                self.mandate=id;self.apply(self.preview(self.update('M-001','Modification démo '+id)))
                self.assertEqual((demo.repository.service(id).root/'documents/note.txt').read_text(),'Document propre à '+id)
                expected=demo.repository.root/mandates.bundle_relative_path(self.metadata(id))
                self.assertEqual(demo.repository.service(id).root,expected)
            self.ok('POST','/api/mandats',self.metadata('mandat-demo'));self.assertEqual(len(self.ok('GET','/api/mandats')['mandats']),3)
            self.assertEqual(original,self.protected_files())
        finally:self.port,self.token,self.origin=port,token,origin;demo.shutdown();demo.server_close();thread.join(timeout=3)

if __name__=='__main__':unittest.main()
