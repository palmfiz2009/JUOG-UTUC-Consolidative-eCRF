import ast
import contextlib
import pathlib
import sys
import types
import unittest
from unittest.mock import patch


class Halt(Exception):
    pass


class ResumeBarrierTests(unittest.TestCase):
    def setUp(self):
        self.state = {'_autosave_identity': 'actor', 'fu_visit_date': 'old-date'}
        self.clicked = set()
        self.events = []
        self.result = {'sections': {}, 'record_version': 5}
        self.st = types.SimpleNamespace(session_state=self.state)
        for name in ('info', 'error', 'success', 'caption'):
            setattr(self.st, name, lambda text, n=name: self.events.append((n, text)))
        self.st.stop = lambda: (_ for _ in ()).throw(Halt('stop'))
        self.st.rerun = lambda: (_ for _ in ()).throw(Halt('rerun'))
        self.st.button = lambda label, **kw: label in self.clicked
        self.st.expander = lambda *a: contextlib.nullcontext()
        self.st.text_input = lambda *a, **kw: 'JUOG-901'
        self.st.selectbox = lambda *a, **kw: '12m'
        self.modules = {
            'streamlit': self.st,
            'isolated_crf_adapter': types.SimpleNamespace(call=lambda *a: self.result if a[1] == 'get_sections' else {}),
            'juog_common': types.SimpleNamespace(valid_registration_id=lambda x: True, restore_draft_state=lambda d: self.state.update({k: v['value'] for k, v in d.items()})),
            'juog_crf_save_ui': types.SimpleNamespace(pending_attempt=lambda *a: False),
            'isolated_uat_faults': types.SimpleNamespace(render=lambda *a: None),
        }
        tree = ast.parse(pathlib.Path(__file__).with_name('isolated_autosave_ui.py').read_text())
        functions = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in ('_clear', 'resume_panel')]
        self.ns = {'_identity': lambda st: 'actor', 'TYPES': {'fu': 'followup'}, 'VISITS': ['12m'], '_read_ok': lambda r, q: True, '_loaded': lambda i, q, r, *, prime_missing=False: {'query': q, 'version': r['record_version']}}
        exec(compile(ast.Module(body=functions, type_ignores=[]), '<resume>', 'exec'), self.ns)

    def run_panel(self):
        with patch.dict(sys.modules, self.modules):
            self.ns['resume_panel']('fu')

    def stage(self):
        self.clicked = {'本人権限を確認して下書きを再開'}
        with self.assertRaisesRegex(Halt, 'rerun'):
            self.run_panel()
        self.clicked.clear()

    def test_switch_clears_old_state_and_stops_before_any_crf_render(self):
        self.stage()
        self.assertNotIn('fu_visit_date', self.state)
        self.assertNotIn('_autosave_fu', self.state)
        with self.assertRaisesRegex(Halt, 'stop'):
            self.run_panel()
        self.assertNotIn('fu_visit_date', self.state)

    def test_empty_target_does_not_restore_previous_visit(self):
        self.stage()
        with self.assertRaises(Halt):
            self.run_panel()
        self.clicked = {'確認済みの下書きを表示'}
        self.run_panel()
        self.assertEqual(self.state['fu_visit_month'], '12ヶ月')
        self.assertNotIn('fu_visit_date', self.state)
        self.assertEqual(self.state['_autosave_fu']['version'], 5)

    def test_target_draft_restores_false_zero_and_date(self):
        self.result['sections'] = {'1': {'data': {'fu_visit_date': {'value': 'target-date'}, 'fu_false': {'value': False}, 'fu_zero': {'value': 0}}}}
        self.stage()
        with self.assertRaises(Halt):
            self.run_panel()
        self.clicked = {'確認済みの下書きを表示'}
        self.run_panel()
        self.assertEqual(self.state['fu_visit_date'], 'target-date')
        self.assertIs(self.state['fu_false'], False)
        self.assertEqual(self.state['fu_zero'], 0)

    def test_changed_identity_discards_staged_draft(self):
        self.stage()
        self.ns['_identity'] = lambda st: 'different-actor'
        with self.assertRaisesRegex(Halt, 'stop'):
            self.run_panel()
        self.assertNotIn('_resume_verified_fu', self.state)

    def test_invalid_server_response_keeps_original_target(self):
        self.ns['_read_ok'] = lambda r, q: False
        self.clicked = {'本人権限を確認して下書きを再開'}
        self.run_panel()
        self.assertEqual(self.state['fu_visit_date'], 'old-date')
        self.assertNotIn('_resume_verified_fu', self.state)


if __name__ == '__main__':
    unittest.main()
