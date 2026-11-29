"""Container binding preserves the editor's browser request protections."""
import sys
import unittest
from email.message import Message
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import editor_server

class EditorBindingTests(unittest.TestCase):
    def handler(self,container=False,host='127.0.0.1:8765',origin='http://127.0.0.1:8765',token='session-token'):
        headers=Message();headers['Host']=host
        if origin is not None:headers['Origin']=origin
        if token is not None:headers['X-Clair-Token']=token
        return SimpleNamespace(client_address=('172.20.0.1',1234),headers=headers,
            server=SimpleNamespace(container_binding=container,server_address=('0.0.0.0' if container else '127.0.0.1',8765),repository=SimpleNamespace(token='session-token')))

    def test_native_binding_stays_loopback_and_rejects_nonlocal_clients(self):
        with patch.object(editor_server,'EditorHTTPServer') as factory:
            result=editor_server.make_server()
            self.assertEqual(factory.call_args.args[0],('127.0.0.1',0));self.assertFalse(result.container_binding)
        with self.assertRaises(editor_server.EditorError) as caught:editor_server.EditorHandler._secure(self.handler(),mutating=True)
        self.assertEqual(caught.exception.code,'forbidden')

    def test_container_binding_is_explicit_and_accepts_bridge_clients(self):
        with patch.object(editor_server,'EditorHTTPServer') as factory:
            result=editor_server.create_server(host='0.0.0.0')
            self.assertEqual(factory.call_args.args[0],('0.0.0.0',0));self.assertTrue(result.container_binding)
        editor_server.EditorHandler._secure(self.handler(container=True),mutating=True)
        with self.assertRaises(ValueError):editor_server.make_server(host='192.168.1.2')

    def test_container_keeps_host_origin_and_token_checks(self):
        cases=[({'host':'attacker.example'},'forbidden_host'),
               ({'host':'127.0.0.1:9999'},'forbidden_host'),
               ({'origin':'https://attacker.example'},'forbidden_origin'),
               ({'origin':None},'forbidden_origin'),
               ({'token':'wrong'},'forbidden_token'),
               ({'token':None},'forbidden_token')]
        for overrides,code in cases:
            with self.subTest(overrides=overrides),self.assertRaises(editor_server.EditorError) as caught:
                editor_server.EditorHandler._secure(self.handler(container=True,**overrides),mutating=True)
            self.assertEqual(caught.exception.code,code)
        with self.assertRaises(editor_server.EditorError):
            editor_server.EditorHandler._secure(self.handler(container=True,origin='https://attacker.example'),mutating=False)

if __name__=='__main__':unittest.main()
