import sys,unittest,tempfile,json,copy,csv,io
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import dataset as ds
from prepare_data import SHEETS

class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)
        (self.root/'config.json').write_text(json.dumps({'title':'Test','example':False}))
        self.rows={
          'Mesures':[{'ID mesure':'M-001','Mesure':'Une mesure','Thématique':'Santé','Valeur cible':2},{'ID mesure':'M-002','Mesure':'Une autre mesure','Thématique':'Santé','Valeur cible':None}],
          'Sources':[{'ID source':'SRC-001','Titre':'Un document'},{'ID source':'SRC-002','Titre':'Second document'}],
          'Preuves':[{'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001','Fait établi':'Texte; avec "guillemets"\net deux lignes.'}],
          'Bilan':[{'ID mesure':'M-001','Verdict':'Tenu','Justification':'Justification','Limites ou incertitudes':None,'Preuves retenues':'P-001','Toutes les sources du bilan':'SRC-001'}],
          'Citations':[{'ID mesure':'M-001','ID source':'SRC-001','Citation exacte':'Une citation'}],
          'Méthode':[{'Rubrique':'A','Convention':'B'}],
          'Par thématique':[{'Thématique':'Santé','ID mesure':'M-001'}]}
        ds._transaction(self.root,ds._csv_bytes(ds._normalize(self.rows)));ds.sync(self.root)
    def edit(self,ops,apply=True,**kwargs):return ds.apply_operations(ops,apply=apply,root=self.root,**kwargs)
    def test_csv_round_trip_and_noop(self):
        data=ds.read_csv(self.root)
        self.assertEqual(data['Preuves'][0]['Fait établi'],self.rows['Preuves'][0]['Fait établi'])
        rev=ds.revision(self.root);stamp=(self.root/'data/csv/mesures.csv').stat().st_mtime_ns
        result=ds.sync(self.root);self.assertEqual(rev,result['revision']);self.assertEqual(stamp,(self.root/'data/csv/mesures.csv').stat().st_mtime_ns)
        self.assertEqual(result['changes']['mesures']['unchanged'],2)
    def test_preview_does_not_write(self):
        rev=ds.revision(self.root)
        r=self.edit([{'action':'update','table':'mesures','id':'M-001','changes':{'Mesure':'Nouveau titre'}}],apply=False)
        self.assertFalse(r['applied']);self.assertEqual(rev,ds.revision(self.root));self.assertEqual(r['changes']['mesures']['modified'],['M-001'])
    def test_add_update_delete(self):
        self.edit([{'action':'add','table':'mesures','row':{'ID mesure':'M-003','Mesure':'Troisième','Thématique':'École'}}])
        self.edit([{'action':'update','table':'mesures','id':'M-003','changes':{'Mesure':'Troisième bis'}}])
        self.assertEqual(ds.get_rows('mesures','Troisième bis',root=self.root)['total'],1)
        self.edit([{'action':'delete','table':'mesures','id':'M-003'}]);self.assertEqual(ds.get_rows('mesures','Troisième',root=self.root)['total'],0)
        with self.assertRaisesRegex(ValueError,'historique'):self.edit([{'action':'add','table':'mesures','row':{'ID mesure':'M-003','Mesure':'Autre identité','Thématique':'École'}}])
    def test_rename_measure_references_and_chain(self):
        result=self.edit([{'action':'update','table':'mesures','id':'M-001','changes':{'ID mesure':'M-009'}}])
        self.assertEqual(result['changes']['mesures']['renamed'],{'M-001':'M-009'})
        data=ds.read_csv(self.root)
        for table in ['Bilan','Preuves','Citations','Par thématique']:self.assertEqual(data[table][0]['ID mesure'],'M-009')
        self.edit([{'action':'update','table':'mesures','id':'M-009','changes':{'ID mesure':'M-010'}}])
        self.assertEqual(json.loads((self.root/'data/aliases.json').read_text())['Mesures']['M-001'],'M-010')
        self.assertEqual(ds.sync(self.root)['changes']['mesures']['renamed'],{})
    def test_rename_source_and_proof_cross_references(self):
        self.edit([{'action':'update','table':'sources','id':'SRC-001','changes':{'ID source':'SRC-009'}}])
        self.edit([{'action':'update','table':'preuves','id':'P-001','changes':{'ID preuve':'P-009'}}])
        data=ds.read_csv(self.root);self.assertEqual(data['Bilan'][0]['Preuves retenues'],'P-009');self.assertEqual(data['Bilan'][0]['Toutes les sources du bilan'],'SRC-009')
        self.assertEqual(data['Preuves'][0]['ID source'],'SRC-009')
    def test_ambiguous_rename_fails(self):
        self.edit([{'action':'add','table':'mesures','row':{'ID mesure':'M-003','Mesure':'Une autre mesure','Thématique':'Santé'}}])
        rev=ds.revision(self.root)
        with self.assertRaisesRegex(ValueError,'ambigu'):self.edit([
          {'action':'update','table':'mesures','id':'M-002','changes':{'ID mesure':'M-020'}},
          {'action':'update','table':'mesures','id':'M-003','changes':{'ID mesure':'M-030'}}])
        self.assertEqual(rev,ds.revision(self.root))
    def test_deletion_cascade_and_atomic_failure(self):
        rev=ds.revision(self.root)
        with self.assertRaisesRegex(ValueError,'mesure inconnue'):self.edit([{'action':'delete','table':'mesures','id':'M-001'}])
        self.assertEqual(rev,ds.revision(self.root))
        self.edit([{'action':'delete','table':'mesures','id':'M-001','cascade':True}])
        data=ds.read_csv(self.root);self.assertEqual(data['Preuves'],[]);self.assertEqual(len(data['Sources']),2)
    def test_revision_guard(self):
        with self.assertRaisesRegex(ValueError,'Révision périmée'):self.edit([],expected_revision='stale')
    def test_csv_rename_without_fk_changes(self):
        path=self.root/'data/csv/mesures.csv'
        path.write_text(path.read_text().replace('M-001','M-100'))
        result=ds.sync(self.root);self.assertEqual(result['changes']['mesures']['renamed'],{'M-001':'M-100'})
        self.assertEqual(ds.read_csv(self.root)['Preuves'][0]['ID mesure'],'M-100')
        self.assertEqual(ds.sync(self.root)['changes']['mesures']['renamed'],{})
    def test_csv_only_state_and_missing_file(self):
        state=json.loads((self.root/'data/input-state.json').read_text())
        self.assertEqual(state['version'],2);self.assertNotIn('excelSha256',state)
        (self.root/'data/csv/mesures.csv').unlink()
        with self.assertRaisesRegex(ValueError,'CSV absent'):ds.sync(self.root)
    def test_empty_table_keeps_optional_headers(self):
        self.edit([{'action':'delete','table':'mesures','id':'M-001','cascade':True},{'action':'delete','table':'mesures','id':'M-002','cascade':True}])
        self.assertEqual(ds.read_csv(self.root)['Mesures'],[])
        self.assertIn('Valeur cible',ds.schema(self.root)['tables']['mesures']['fields'])
        self.edit([{'action':'add','table':'mesures','row':{'ID mesure':'M-003','Mesure':'Nouvelle','Thématique':'Santé','Valeur cible':'3'}}])
        self.assertEqual(ds.read_csv(self.root)['Mesures'][0]['Valeur cible'],'3')
    def test_unknown_column_fails(self):
        with self.assertRaisesRegex(ValueError,'colonnes inconnues'):self.edit([{'action':'update','table':'mesures','id':'M-001','changes':{'Verict':'Tenu'}}])

if __name__=='__main__':unittest.main()
