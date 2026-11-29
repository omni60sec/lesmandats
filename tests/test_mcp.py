"""Real MCP stdio integration on disposable CSV mandates, never production data."""
import csv
import importlib.util
import json
import sys
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import dataset as ds
import mandates

HAS_MCP = importlib.util.find_spec('mcp') is not None


def result_json(result):
    if result.isError:
        raise AssertionError(str(result.content))
    return result.structuredContent or json.loads(next(c.text for c in result.content if c.type == 'text'))


def csv_fixture(root):
    """Identical IDs and content deliberately occur in two different mandates."""
    root.mkdir(parents=True, exist_ok=True)
    (root / 'config.json').write_text(json.dumps({'title': 'Mandat de test', 'example': True}), encoding='utf-8')
    tables = {
        'mesures': (['ID mesure', 'Mesure', 'Thématique'], [{'ID mesure': 'M-001', 'Mesure': 'Une mesure', 'Thématique': 'Santé'}]),
        'bilans': (['ID mesure', 'Verdict', 'Justification', 'Limites ou incertitudes'], [{'ID mesure': 'M-001', 'Verdict': 'Tenu', 'Justification': 'Un résultat', 'Limites ou incertitudes': ''}]),
        'sources': (['ID source', 'Titre'], [{'ID source': 'SRC-001', 'Titre': 'Un document'}]),
        'preuves': (['ID preuve', 'ID mesure', 'ID source', 'Fait établi'], [{'ID preuve': 'P-001', 'ID mesure': 'M-001', 'ID source': 'SRC-001', 'Fait établi': 'Un fait'}]),
        'citations': (['ID citation', 'ID mesure', 'ID source', 'Citation exacte'], [{'ID citation': 'C-001', 'ID mesure': 'M-001', 'ID source': 'SRC-001', 'Citation exacte': 'Une citation'}]),
        'methode': (['Rubrique', 'Convention'], [{'Rubrique': 'Sources', 'Convention': 'Citer les documents'}]),
        'thematiques': (['Thématique', 'ID mesure'], [{'Thématique': 'Santé', 'ID mesure': 'M-001'}]),
    }
    folder = root / 'data' / 'csv'
    folder.mkdir(parents=True)
    for slug, (fields, rows) in tables.items():
        with (folder / f'{slug}.csv').open('w', encoding='utf-8', newline='') as handle:
            writer = csv.DictWriter(handle, fields, delimiter=';')
            writer.writeheader()
            writer.writerows(rows)
    ds.sync(root)


def snapshot(root):
    return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob('*') if p.is_file() and not p.name.endswith('.lock')}


@asynccontextmanager
async def client_for(root):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    params = StdioServerParameters(command=sys.executable, args=[str(ROOT / 'scripts/mcp_server.py'), '--root', str(root)], cwd=str(ROOT))
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as client:
            initialized = await client.initialize()
            assert initialized.serverInfo.name == 'Clair data'
            yield client


@unittest.skipUnless(HAS_MCP, 'Installer requirements-mcp.txt pour les tests MCP optionnels')
class MCPProtocolTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.ids = ['mandat-a', 'mandat-b']
        metadata = [{
            'id': mid, 'country':'france', 'type': 'presidentiel' if mid=='mandat-a' else 'municipal', 'title': f'Mandat {mid}', 'person': 'Personne fictive',
            'office': 'Maire', 'territory': 'Commune fictive', 'startYear': 2020,
            'endYear': 2026, 'assessmentDate': '2026-01-01', 'description': '',
        } for mid in self.ids]
        for item in metadata:csv_fixture(self.root / mandates.bundle_relative_path(item))
        (self.root / 'mandats' / 'index.json').write_text(json.dumps({'version': 1, 'countries':[{'id':'france','label':'France','code':'FR'}], 'defaultCountry':'france', 'defaultMandat': self.ids[0], 'mandats': metadata}), encoding='utf-8')

    async def test_protocol_resources_and_mandate_isolated_edit(self):
        async with client_for(self.root) as client:
            tools = await client.list_tools()
            names = {tool.name for tool in tools.tools}
            self.assertTrue({'clair_mandats', 'clair_schema', 'clair_rows', 'clair_preview_changes', 'clair_apply_changes'} <= names)
            self.assertFalse(any('excel' in name for name in names))
            catalogue = result_json(await client.call_tool('clair_mandats', {}))
            self.assertEqual([m['id'] for m in catalogue['mandats']], self.ids)
            self.assertEqual([m['type'] for m in catalogue['mandats']], ['presidentiel','municipal'])
            self.assertEqual(catalogue['defaultCountry'],'france');self.assertEqual([m['country'] for m in catalogue['mandats']],['france','france'])
            resources = await client.list_resources()
            self.assertTrue({'clair://guide', 'clair://schema', 'clair://mandats'} <= {str(r.uri).rstrip('/') for r in resources.resources})
            resource = await client.read_resource('clair://schema')
            schema = json.loads(resource.contents[0].text)
            self.assertEqual(schema['mandatId'], 'mandat-a')
            self.assertIn('mesures', schema['tables'])

            for mid in self.ids:
                result = result_json(await client.call_tool('clair_rows', {'mandat_id': mid, 'table': 'mesures', 'query': 'M-001'}))
                self.assertEqual(result['mandatId'], mid)
                self.assertEqual(result['rows'][0]['Mesure'], 'Une mesure')

            ops = [{'action': 'update', 'table': 'mesures', 'id': 'M-001', 'changes': {'Mesure': 'Une mesure corrigée'}}]
            before = snapshot(self.root)
            preview = result_json(await client.call_tool('clair_preview_changes', {'mandat_id': 'mandat-a', 'operations': ops}))
            self.assertFalse(preview['applied'])
            self.assertEqual(preview['mandatId'], 'mandat-a')
            self.assertEqual(snapshot(self.root), before)
            stale = await client.call_tool('clair_apply_changes', {'mandat_id': 'mandat-a', 'operations': ops, 'expected_revision': 'mandat-a:perimee'})
            self.assertTrue(stale.isError)
            # Identical data must not make one mandate's preview valid for another.
            crossed = await client.call_tool('clair_apply_changes', {'mandat_id': 'mandat-b', 'operations': ops, 'expected_revision': preview['revision']})
            self.assertTrue(crossed.isError)
            self.assertEqual(snapshot(self.root), before)
            other_before = snapshot(mandates.resolve(self.root,'mandat-b'))
            applied = result_json(await client.call_tool('clair_apply_changes', {'mandat_id': 'mandat-a', 'operations': ops, 'expected_revision': preview['revision']}))
            self.assertTrue(applied['applied'])
            self.assertEqual(applied['mandatId'], 'mandat-a')
            self.assertEqual(snapshot(mandates.resolve(self.root,'mandat-b')), other_before)
            updated = result_json(await client.call_tool('clair_rows', {'mandat_id': 'mandat-a', 'table': 'mesures'}))
            self.assertEqual(updated['rows'][0]['Mesure'], 'Une mesure corrigée')
            reused = await client.call_tool('clair_apply_changes', {'mandat_id': 'mandat-a', 'operations': ops, 'expected_revision': preview['revision']})
            self.assertTrue(reused.isError)

            rename = [{'action': 'update', 'table': 'mesures', 'id': 'M-001', 'changes': {'ID mesure': 'M-009'}}]
            rename_preview = result_json(await client.call_tool('clair_preview_changes', {'mandat_id': 'mandat-a', 'operations': rename}))
            renamed = result_json(await client.call_tool('clair_apply_changes', {'mandat_id': 'mandat-a', 'operations': rename, 'expected_revision': rename_preview['revision']}))
            self.assertEqual(renamed['changes']['mesures']['renamed'], {'M-001': 'M-009'})
            proofs = result_json(await client.call_tool('clair_rows', {'mandat_id': 'mandat-a', 'table': 'preuves'}))
            self.assertEqual(proofs['rows'][0]['ID mesure'], 'M-009')
            self.assertEqual(snapshot(mandates.resolve(self.root,'mandat-b')), other_before)

    async def test_missing_unknown_or_unsafe_scope_cannot_write(self):
        async with client_for(self.root) as client:
            before = snapshot(self.root)
            ops = [{'action': 'update', 'table': 'mesures', 'id': 'M-001', 'changes': {'Mesure': 'Interdit'}}]
            for tool, arguments in [
                ('clair_preview_changes', {'operations': ops}),
                ('clair_apply_changes', {'operations': ops, 'expected_revision': 'anything'}),
                ('clair_apply_changes', {'mandat_id': 'mandat-a', 'operations': ops, 'expected_revision': ''}),
                ('clair_rows', {'mandat_id': 'mandat-a', 'table': 'mesures', 'limit': 201}),
            ]:
                with self.subTest(tool=tool, arguments=arguments):
                    self.assertTrue((await client.call_tool(tool, arguments)).isError)
            for mid in ['inconnu', '../mandat-a', '../../outside', '/tmp', 'mandat-a/../mandat-b', '']:
                for tool, arguments in [('clair_schema', {}), ('clair_rows', {'table': 'mesures'}), ('clair_preview_changes', {'operations': ops}), ('clair_apply_changes', {'operations': ops, 'expected_revision': 'anything'})]:
                    with self.subTest(mandat=mid, tool=tool):
                        self.assertTrue((await client.call_tool(tool, {**arguments, 'mandat_id': mid})).isError)
            self.assertEqual(snapshot(self.root), before)
            # Reading B must not change the default selection of a subsequent call.
            await client.call_tool('clair_schema', {'mandat_id': 'mandat-b'})
            default = result_json(await client.call_tool('clair_schema', {}))
            self.assertEqual(default['mandatId'], 'mandat-a')

    async def test_legacy_flat_catalogue_without_type_remains_readable(self):
        source=mandates.resolve(self.root,'mandat-a');source.rename(self.root/'mandats/mandat-a')
        catalogue=mandates.catalog(self.root);del catalogue['mandats'][0]['type'];del catalogue['mandats'][0]['country']
        (self.root/'mandats/index.json').write_text(json.dumps(catalogue))
        async with client_for(self.root) as client:
            result=result_json(await client.call_tool('clair_rows',{'mandat_id':'mandat-a','table':'mesures'}))
            self.assertEqual(result['rows'][0]['ID mesure'],'M-001')
            catalogue=result_json(await client.call_tool('clair_mandats',{}))
            self.assertNotIn('type',catalogue['mandats'][0])

    async def test_legacy_csv_root_has_no_implicit_mandate(self):
        root = mandates.resolve(self.root,'mandat-a')
        async with client_for(root) as client:
            schemas = result_json(await client.call_tool('clair_schema', {}))
            self.assertIsNone(schemas['mandatId'])
            catalogue = result_json(await client.call_tool('clair_mandats', {}))
            self.assertEqual(catalogue['mandats'], [])
            preview = result_json(await client.call_tool('clair_preview_changes', {'operations': []}))
            self.assertFalse(preview['applied'])
            self.assertTrue((await client.call_tool('clair_schema', {'mandat_id': 'mandat-a'})).isError)


if __name__ == '__main__':
    unittest.main()
