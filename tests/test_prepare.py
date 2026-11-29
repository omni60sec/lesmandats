import copy
import importlib.util
import tempfile
import unittest
from pathlib import Path
import json

spec=importlib.util.spec_from_file_location('prepare',Path(__file__).resolve().parents[1]/'scripts/prepare_data.py')
prepare=importlib.util.module_from_spec(spec);spec.loader.exec_module(prepare)
import dataset
from mandates import resolve

class ConversionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data={
          'Mesures':[{'ID mesure':'M-001','Mesure':'Une mesure','Thématique':'Santé'}, {'ID mesure':'M-002','Mesure':'Autre mesure','Thématique':'École'}],
          'Sources':[{'ID source':'SRC-001','Titre':'Un document'}],
          'Preuves':[{'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001','Fait établi':'Un constat'}, {'ID preuve':'P-002','ID mesure':'M-002','ID source':'SRC-001','Fait établi':'Autre constat'}],
          'Bilan':[{'ID mesure':'M-001','Preuves retenues':'P-001'}],
          'Citations':[],'Par thématique':[]}
    def test_relations(self):
        actual=dataset.read_csv(resolve(prepare.ROOT));prepare.validate(actual)
    def test_duplicate_fails(self):
        data=copy.deepcopy(self.data);data['Mesures'].append(copy.deepcopy(data['Mesures'][0]))
        with self.assertRaisesRegex(ValueError,'double'):prepare.validate(data)
    def test_orphan_source_fails(self):
        data=copy.deepcopy(self.data);data['Preuves'][0]['ID source']='SRC-999999'
        with self.assertRaisesRegex(ValueError,'source inconnue'):prepare.validate(data)
    def test_cross_measure_proof_fails(self):
        data=copy.deepcopy(self.data);data['Bilan'][0]['Preuves retenues']=next(p['ID preuve'] for p in data['Preuves'] if p['ID mesure']!=data['Bilan'][0]['ID mesure'])
        with self.assertRaisesRegex(ValueError,'autre mesure'):prepare.validate(data)
    def test_reproducible_generation(self):
        first,_=prepare.generate(resolve(prepare.ROOT))
        second,_=prepare.generate(resolve(prepare.ROOT))
        self.assertEqual(first,second)
    def test_chunk_limit(self):
        text='Une information importante. '*100
        chunks=prepare.split_passages(text,900)
        self.assertTrue(all(len(c)<=900 for c in chunks))
        self.assertEqual(' '.join(chunks),' '.join(text.split()))
    def test_csv_literal_formula_is_text(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);rows={name:[] for name in prepare.SHEETS}
            rows['Mesures']=[{'ID mesure':'M-001','Mesure':'=1+1','Thématique':'Santé'}]
            dataset._transaction(root,dataset._csv_bytes(rows))
            self.assertEqual(dataset.read_csv(root)['Mesures'][0]['Mesure'],'=1+1')

    def test_add_modify_delete_and_noop(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            old={'content/mesures/M-001.md':'stable','content/mesures/M-002.md':'ancien','content/mesures/M-003.md':'supprimé'}
            prepare.apply_generated(root,old)
            stamp=(root/'content/mesures/M-001.md').stat().st_mtime_ns
            new={'content/mesures/M-001.md':'stable','content/mesures/M-002.md':'modifié','content/mesures/M-004.md':'ajouté'}
            change=prepare.apply_generated(root,new)
            self.assertEqual({k:len(v) for k,v in change.items()},{'added':1,'modified':1,'deleted':1,'unchanged':1})
            self.assertEqual(stamp,(root/'content/mesures/M-001.md').stat().st_mtime_ns)
            self.assertFalse((root/'content/mesures/M-003.md').exists())
            self.assertEqual(len(prepare.apply_generated(root,new)['unchanged']),3)

    def test_deleted_measure_cannot_leave_orphan_proofs(self):
        data=copy.deepcopy(self.data);mid=data['Preuves'][0]['ID mesure']
        data['Mesures']=[m for m in data['Mesures'] if m['ID mesure']!=mid]
        with self.assertRaisesRegex(ValueError,'mesure inconnue'):prepare.validate(data)

    def test_csv_order_does_not_change_records(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);rows={name:[] for name in prepare.SHEETS}
            rows['Mesures']=[{'ID mesure':'M-002','Mesure':'Deuxième','Thématique':'Santé'},{'ID mesure':'M-001','Mesure':'Première','Thématique':'École'}]
            dataset._transaction(root,dataset._csv_bytes(rows));first=dataset.read_csv(root)
            rows['Mesures'].reverse();dataset._transaction(root,dataset._csv_bytes(rows))
            self.assertEqual(first,dataset.read_csv(root))

    def test_empty_dataset_is_valid_but_orphans_fail(self):
        rows={name:[] for name in prepare.SHEETS};prepare.validate(rows)
        rows['Preuves']=[{'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001'}]
        with self.assertRaisesRegex(ValueError,'mesure inconnue'):prepare.validate(rows)

    def test_mandate_metadata_in_generated_files(self):
        files,report=prepare.generate(resolve(prepare.ROOT))
        self.assertEqual(report['mandateId'],'emmanuel-macron-2017-2022')
        site=json.loads(files['data/normalized/site.json'])
        self.assertEqual(site['mandateId'],report['mandateId'])
        self.assertEqual(report['mandate']['country'],'france');self.assertEqual(site['mandate']['country'],'france')
        self.assertEqual(report['mandate']['type'],'presidentiel');self.assertEqual(site['mandate']['type'],'presidentiel')
        self.assertEqual(len(report['sourceFiles']),7)
        self.assertNotIn('sourceFile',report)

if __name__=='__main__':unittest.main()
