import copy,csv,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import dataset
import mandates
import prepare_data

class MandatesTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
        self.meta={'id':'ville-a-2020-2026','type':'municipal','country':'france','title':'Ville A — 2020–2026','person':'Camille Martin','office':'Maire','territory':'Ville A','startYear':2020,'endYear':2026,'assessmentDate':'','description':''}
    def create(self,id=None,kind=None):
        metadata={**self.meta,**({'id':id} if id else {}),**({'type':kind} if kind else {})};mandates.create_mandate(self.root,metadata)
        return mandates.resolve(self.root,metadata['id'])
    def test_creation_empty_full_headers_and_generation(self):
        bundle=self.create();self.assertEqual(mandates.resolve(self.root),bundle)
        self.assertEqual(mandates.catalog(self.root)['defaultMandat'],self.meta['id'])
        self.assertEqual(mandates.list_mandates(self.root),[self.meta])
        self.assertEqual(set(dataset.read_csv(bundle)),set(dataset.SHEETS))
        self.assertTrue(all(not rows for rows in dataset.read_csv(bundle).values()))
        self.assertEqual(dataset.schema(bundle)['tables']['sources']['fields'],mandates.DEFAULT_HEADERS['Sources'])
        self.assertIn('Sous-thème',dataset.schema(bundle)['tables']['mesures']['fields'])
        state=json.loads((bundle/'data/input-state.json').read_text());self.assertEqual(state['version'],2)
        files,report=prepare_data.generate(bundle);self.assertEqual(report['chunks'],0);self.assertEqual(report['mandateId'],self.meta['id'])
        self.assertEqual(json.loads(files['data/normalized/site.json'])['sheets']['Mesures'],[])
    def test_template_preserves_additional_headers(self):
        first=self.create();path=first/'data/csv/mesures.csv'
        path.write_text(path.read_text().rstrip('\n')+';Champ personnalisé\n')
        dataset.sync(first);second=self.create('depute-a-2024-2029')
        self.assertIn('Champ personnalisé',dataset.schema(second)['tables']['mesures']['fields'])
        dataset.apply_operations([{'action':'add','table':'mesures','row':{'ID mesure':'M-001','Mesure':'Test','Thématique':'Santé','Champ personnalisé':'Disponible'}}],apply=True,root=second)
        self.assertEqual(dataset.read_csv(second)['Mesures'][0]['Champ personnalisé'],'Disponible')
    def test_identical_ids_and_rename_delete_are_isolated(self):
        first=self.create();second=self.create('region-b-2021-2028',kind='autre')
        ops=[{'action':'add','table':'mesures','row':{'ID mesure':'M-001','Mesure':'Même engagement','Thématique':'Mobilité'}},
             {'action':'add','table':'sources','row':{'ID source':'SRC-001','Titre':'Même titre'}},
             {'action':'add','table':'preuves','row':{'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001','Fait établi':'Un constat'}}]
        for bundle in (first,second):dataset.apply_operations(ops,apply=True,root=bundle)
        second_rev=dataset.revision(second);second_files={p.name:p.read_bytes() for p in (second/'data/csv').glob('*.csv')}
        dataset.apply_operations([{'action':'update','table':'mesures','id':'M-001','changes':{'ID mesure':'M-002'}}],apply=True,root=first)
        dataset.apply_operations([{'action':'delete','table':'mesures','id':'M-002','cascade':True}],apply=True,root=first)
        self.assertEqual(dataset.read_csv(first)['Mesures'],[]);self.assertEqual(dataset.read_csv(second)['Preuves'][0]['ID mesure'],'M-001')
        self.assertEqual(dataset.revision(second),second_rev)
        self.assertEqual(second_files,{p.name:p.read_bytes() for p in (second/'data/csv').glob('*.csv')})
        self.assertEqual(json.loads((second/'data/aliases.json').read_text())['Mesures'],{})
    def test_metadata_revision_guard_and_nullable_end(self):
        first=self.create();revision=dataset.revision(first)
        index=mandates.catalog(self.root);index['mandats'][0]['description']='Texte corrigé'
        (self.root/'mandats/index.json').write_text(json.dumps(index))
        self.assertNotEqual(dataset.revision(first),revision)
        with self.assertRaisesRegex(ValueError,'Révision périmée'):dataset.apply_operations([],apply=True,expected_revision=revision,root=first)
        item=mandates.create_mandate(self.root,{**self.meta,'id':'mandat-en-cours','endYear':None})
        self.assertIsNone(item['endYear'])
    def test_legacy_resolution_and_unknown_ids(self):
        self.assertEqual(mandates.resolve(self.root),self.root);self.assertEqual(mandates.list_mandates(self.root),[])
        with self.assertRaisesRegex(ValueError,'catalogue'):mandates.resolve(self.root,'unknown')
        self.create()
        with self.assertRaisesRegex(ValueError,'inconnu'):mandates.resolve(self.root,'unknown')
    def test_invalid_metadata_duplicate_and_path_exclusions(self):
        self.create()
        for changes in ({'id':'../outside'},{'id':'/tmp/outside'},{'id':'UPPER'},{'endYear':2019},{'startYear':True},{'title':''},{'office':'x'*201},{'assessmentDate':'2024-02-31'},{'unknown':'value'}):
            with self.subTest(changes=changes),self.assertRaises(ValueError):mandates.create_mandate(self.root,{**self.meta,'id':'new-mandate',**changes})
        with self.assertRaisesRegex(ValueError,'déjà utilisé'):self.create()
        for name in ('../outside','/tmp/outside','a/b'):
            with self.assertRaises(ValueError):mandates.resolve(self.root,name)
        self.assertEqual(len(mandates.list_mandates(self.root)),1)
    def test_symlink_bundle_data_and_catalog_are_rejected(self):
        bundle=self.create();data=bundle/'data';data.rename(bundle/'real-data');data.symlink_to(bundle/'real-data',target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'symbolique'):mandates.resolve(self.root)
        data.unlink();(bundle/'real-data').rename(data)
        bundle.rename(bundle.with_name('original'));bundle.symlink_to(bundle.with_name('original'),target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'symbolique'):mandates.resolve(self.root)
        index=self.root/'mandats/index.json';index.rename(index.with_name('real-index.json'));index.symlink_to(index.with_name('real-index.json'))
        with self.assertRaisesRegex(ValueError,'symbolique'):mandates.catalog(self.root)
    def test_creation_rolls_back_when_catalog_write_fails(self):
        original=dataset._transaction
        def transaction(root,files):
            if 'mandats/index.json' in files:raise OSError('simulated disk failure')
            return original(root,files)
        with patch.object(dataset,'_transaction',side_effect=transaction),self.assertRaises(OSError):self.create()
        self.assertEqual(mandates.list_mandates(self.root),[])
        self.assertFalse((self.root/mandates.bundle_relative_path(self.meta)).exists())
        self.assertFalse(list((self.root/'mandats').rglob('.new-mandate-*')))

    def test_typed_layout_and_metadata_are_explicit(self):
        for kind,folder in mandates.TYPE_DIRECTORIES.items():
            bundle=self.create('mandat-'+kind,kind=kind)
            self.assertEqual(bundle,self.root/'mandats/france'/folder/('mandat-'+kind))
            metadata=mandates.metadata_for_bundle(bundle)
            self.assertEqual(metadata['type'],kind)
            self.assertEqual(mandates.bundle_relative_path(metadata),bundle.relative_to(self.root))
        # IDs remain unique across the category directories.
        with self.assertRaisesRegex(ValueError,'déjà utilisé'):self.create('mandat-municipal',kind='presidentiel')

    def test_omitted_creation_type_defaults_to_other_without_guessing_office(self):
        metadata={key:value for key,value in self.meta.items() if key not in ('type','country')}
        metadata['office']='Président de la République'
        created=mandates.create_mandate(self.root,metadata)
        self.assertEqual(created['type'],'autre')
        self.assertEqual(mandates.resolve(self.root),self.root/'mandats/france/autres'/self.meta['id'])

    def test_legacy_catalogue_without_type_keeps_flat_path(self):
        bundle=self.create();flat=self.root/'mandats'/self.meta['id'];bundle.rename(flat)
        index=mandates.catalog(self.root);del index['mandats'][0]['type'];del index['mandats'][0]['country']
        (self.root/'mandats/index.json').write_text(json.dumps(index))
        self.assertEqual(mandates.resolve(self.root),flat)
        self.assertNotIn('type',mandates.metadata_for_bundle(flat))
        self.assertEqual(mandates.bundle_relative_path(index['mandats'][0]),Path('mandats')/self.meta['id'])
        created=mandates.create_mandate(self.root,{key:value for key,value in {**self.meta,'id':'nouveau'}.items() if key not in ('type','country')})
        self.assertEqual(created['type'],'autre');self.assertNotIn('type',mandates.catalog(self.root)['mandats'][0])
        self.assertEqual(mandates.resolve(self.root,self.meta['id']),flat)

    def test_invalid_type_rejected_on_create_and_catalog_read(self):
        self.create();before=(self.root/'mandats/index.json').read_bytes()
        for kind in ('presidentiels','mairie','../municipaux','',None,[],1):
            with self.subTest(kind=kind),self.assertRaisesRegex(ValueError,'Type de mandat invalide'):
                mandates.create_mandate(self.root,{**self.meta,'id':'invalide','type':kind})
            self.assertEqual((self.root/'mandats/index.json').read_bytes(),before)
        index=mandates.catalog(self.root);index['mandats'][0]['type']='../../outside'
        (self.root/'mandats/index.json').write_text(json.dumps(index))
        with self.assertRaisesRegex(ValueError,'Type de mandat invalide'):mandates.catalog(self.root)

    def test_typed_entry_cannot_fall_back_to_flat_or_different_category(self):
        bundle=self.create();flat=self.root/'mandats'/self.meta['id'];bundle.rename(flat)
        with self.assertRaisesRegex(ValueError,'Dossier du mandat absent'):mandates.resolve(self.root)
        self.assertIsNone(mandates.metadata_for_bundle(flat))
        other=self.root/'mandats/france/presidentiels'/self.meta['id'];other.parent.mkdir();flat.rename(other)
        with self.assertRaisesRegex(ValueError,'Dossier du mandat absent'):mandates.resolve(self.root)
        self.assertIsNone(mandates.metadata_for_bundle(other))

    def test_category_symlink_is_rejected_for_reads_and_creation(self):
        self.create();category=self.root/'mandats/france/municipaux';original=self.root/'mandats/france/original-category'
        category.rename(original);category.symlink_to(original,target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'symbolique'):mandates.resolve(self.root)
        with self.assertRaisesRegex(ValueError,'symbolique'):self.create('nouveau-municipal')
        self.assertFalse((original/'nouveau-municipal').exists())

    def test_country_registry_defaults_and_creation_selection(self):
        empty=mandates.catalog(self.root)
        self.assertEqual(empty['countries'],[{'id':'france','label':'France','code':'FR'}]);self.assertEqual(empty['defaultCountry'],'france')
        self.assertFalse((self.root/'mandats/index.json').exists())
        self.create();index=mandates.catalog(self.root)
        index['countries'].append({'id':'belgique','label':'Belgique','code':'BE'});index['defaultCountry']='belgique'
        (self.root/'mandats/index.json').write_text(json.dumps(index))
        created=mandates.create_mandate(self.root,{key:value for key,value in {**self.meta,'id':'mandat-belge'}.items() if key!='country'})
        self.assertEqual(created['country'],'belgique')
        self.assertEqual(mandates.resolve(self.root,'mandat-belge'),self.root/'mandats/belgique/municipaux/mandat-belge')
        self.assertEqual(mandates.metadata_for_bundle(mandates.resolve(self.root,'mandat-belge'))['country'],'belgique')
        with self.assertRaisesRegex(ValueError,'Pays inconnu'):mandates.create_mandate(self.root,{**self.meta,'id':'inconnu','country':'ailleurs'})
        with self.assertRaises(ValueError):mandates.create_mandate(self.root,{**self.meta,'id':'invalide','country':'../outside'})

    def test_legacy_typed_without_country_remains_read_only_and_resolves(self):
        bundle=self.create();legacy=self.root/'mandats/municipaux'/self.meta['id'];legacy.parent.mkdir();bundle.rename(legacy)
        index=mandates.catalog(self.root);del index['mandats'][0]['country'];del index['countries'];del index['defaultCountry']
        path=self.root/'mandats/index.json';path.write_text(json.dumps(index));before=path.read_bytes()
        self.assertEqual(mandates.resolve(self.root),legacy)
        loaded=mandates.catalog(self.root);self.assertEqual(loaded['defaultCountry'],'france');self.assertNotIn('country',loaded['mandats'][0])
        self.assertNotIn('country',mandates.metadata_for_bundle(legacy));self.assertEqual(path.read_bytes(),before)

    def test_country_registry_validation(self):
        self.create();index=mandates.catalog(self.root)
        invalid=[{**index,'countries':[]},{**index,'defaultCountry':'inconnu'},
            {**index,'countries':[{'id':'france','label':'','code':'FR'}]},
            {**index,'countries':[{'id':'../escape','label':'France','code':'FR'}]},
            {**index,'countries':[{'id':'france','label':'France','code':'FRA'}]},
            {**index,'countries':index['countries']*2}]
        invalid.append({**index,'mandats':[{**self.meta,'country':'inconnu'}]})
        for broken in invalid:
            with self.subTest(broken=broken):
                (self.root/'mandats/index.json').write_text(json.dumps(broken))
                with self.assertRaises(ValueError):mandates.catalog(self.root)

    def test_country_symlink_and_missing_country_path_never_fall_back(self):
        bundle=self.create();country=self.root/'mandats/france';original=self.root/'mandats/original-country'
        country.rename(original);country.symlink_to(original,target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'symbolique'):mandates.resolve(self.root)
        with self.assertRaisesRegex(ValueError,'symbolique'):self.create('nouveau')
        country.unlink();original.rename(country)
        typed=self.root/'mandats/municipaux'/self.meta['id'];typed.parent.mkdir();bundle.rename(typed)
        with self.assertRaisesRegex(ValueError,'Dossier du mandat absent'):mandates.resolve(self.root)
        self.assertIsNone(mandates.metadata_for_bundle(typed))

    def test_country_id_may_resemble_a_directory_name(self):
        self.create();index=mandates.catalog(self.root);index['countries'].append({'id':'mandats','label':'Pays de test','code':'ZZ'})
        (self.root/'mandats/index.json').write_text(json.dumps(index))
        item=mandates.create_mandate(self.root,{**self.meta,'id':'autre-pays','country':'mandats'})
        self.assertEqual(mandates.metadata_for_bundle(mandates.resolve(self.root,item['id'])),item)

if __name__=='__main__':unittest.main()
