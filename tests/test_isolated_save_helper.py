"""Offline regression checks for the isolated, no-notification save helper."""
from contextlib import contextmanager
from copy import deepcopy
import importlib
import sys
import types
import unittest
from unittest.mock import patch


class FakeSt(types.ModuleType):
    def __init__(self):
        super().__init__("streamlit")
        self.session_state = {}
        self.secrets = {"registry": {"expected_spreadsheet_id": "fixture-sheet"}}
        self.messages = []

    @contextmanager
    def spinner(self, text, show_time=False):
        self.messages.append(("spinner", text, show_time))
        yield

    def success(self, text): self.messages.append(("success", text))
    def error(self, text): self.messages.append(("error", text))
    def warning(self, text): self.messages.append(("warning", text))
    def info(self, text): self.messages.append(("info", text))


class IsolatedSaveHelperTests(unittest.TestCase):
    def setUp(self):
        import clinical_validation
        import isolated_correction_ui
        import isolated_crf_adapter
        import juog_common
        import juog_crf_save_ui

        self.helper = importlib.reload(juog_crf_save_ui)
        self.st = FakeSt()
        self.calls = []
        self.responses = []
        self.mail_calls = []
        self.patchers = [
            patch.dict(sys.modules, {"streamlit": self.st}),
            patch.object(isolated_crf_adapter, "actor_key", lambda _st: "actor-A"),
            patch.object(clinical_validation, "validate_payload", lambda _p: {"ok": True, "missing": [], "errors": []}),
            patch.object(isolated_correction_ui, "snapshot_form", lambda _page, _state: {"synthetic": True}),
            patch.object(juog_common, "registry_call", lambda action, payload=None: {
                "ok": True, "backend_version": "v2.2.10", "spreadsheet_id": "fixture-sheet"
            } if action == "backend_info" else {"ok": False, "error": "unexpected"}),
            patch.object(juog_common, "save_crf_payload", self._save),
            patch.object(juog_common, "delete_crf_draft", lambda *args: {"ok": True}),
        ]
        if hasattr(juog_common, "send_email"):
            self.patchers.append(patch.object(juog_common, "send_email", lambda *a: self.mail_calls.append(a)))
        for p in self.patchers:
            p.start()
            self.addCleanup(p.stop)

    def _save(self, payload):
        self.calls.append(deepcopy(payload))
        return self.responses.pop(0)

    def payload(self, uuid="fixture-uuid"):
        return {
            "registration_id": "JUOG-901", "crf_type": "perioperative_30d", "visit": "30d",
            "record_key": "JUOG-901|perioperative_30d|30d", "submission_id": uuid,
            "reporter_email": "synthetic@example.invalid", "data": {"fictional": True},
        }

    def receipt(self, payload, **overrides):
        value = {
            "ok": True, "submission_id": payload["submission_id"], "record_key": payload["record_key"],
            "crf_type": payload["crf_type"], "visit": payload["visit"], "spreadsheet_id": "fixture-sheet",
            "audit_verified": True, "record_version": 1, "existing": False,
        }
        value.update(overrides)
        return value

    def test_success_confirms_version_and_keeps_mail_disabled(self):
        payload = self.payload()
        self.responses = [self.receipt(payload)]
        ok = self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", payload=payload, current_visit="30d")
        self.assertTrue(ok)
        self.assertEqual(self.st.session_state["peri_sent_version"], "1")
        self.assertEqual(self.st.session_state[self.helper.attempt_key("peri")]["status"], "complete")
        self.assertFalse(self.mail_calls)
        self.assertEqual(len(self.calls), 1)

    def test_section_cleanup_binds_commit_and_distinguishes_bad_cleanup_receipt(self):
        import juog_common

        payload = self.payload()
        cleanup = {"ok": True, "audit_verified": True, "deleted": True, "record_version": 1,
                   "record_key": payload["record_key"], "submission_id": payload["submission_id"]}
        for received_uuid, failed in ((payload["submission_id"], False), ("different-uuid", True)):
            self.st.session_state.clear()
            self.responses = [self.receipt(payload, section_draft_cleanup_supported=True)]
            with patch.object(juog_common, "delete_crf_draft",
                              return_value={**cleanup, "submission_id": received_uuid}) as delete:
                self.assertTrue(self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901",
                                                                     payload=payload, current_visit="30d"))
                delete.assert_called_once_with("JUOG-901", "perioperative_30d", "30d",
                                               committed_submission_id=payload["submission_id"], committed_version=1)
            self.assertIs(self.st.session_state["peri_sent_draft_delete_failed"], failed)

    def test_uncertain_result_reuses_frozen_uuid_and_payload(self):
        payload = self.payload()
        self.responses = [{"ok": False, "error": "RESULT_UNCONFIRMED"}, self.receipt(payload, record_version=2)]
        first = self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", payload=payload, current_visit="30d")
        frozen = deepcopy(self.st.session_state[self.helper.attempt_key("peri")]["payload"])
        second = self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", current_visit="30d")
        self.assertFalse(first)
        self.assertTrue(second)
        self.assertEqual(self.calls, [payload, payload])
        self.assertEqual(frozen["submission_id"], "fixture-uuid")
        self.assertEqual(self.st.session_state["peri_sent_version"], "2")
        self.assertFalse(self.mail_calls)

    def test_backend_binding_mismatch_fails_closed_before_save(self):
        import juog_common
        with patch.object(juog_common, "registry_call", lambda *_a, **_k: {
            "ok": True, "backend_version": "v2.2.10", "spreadsheet_id": "wrong-sheet"
        }):
            ok = self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", payload=self.payload(), current_visit="30d")
        self.assertFalse(ok)
        self.assertEqual(self.calls, [])
        self.assertNotIn("peri_sent", self.st.session_state)

    def test_actor_change_and_bad_receipt_fail_closed(self):
        payload = self.payload()
        key = self.helper.attempt_key("peri")
        self.st.session_state[key] = {"actor_key": "actor-B", "payload": payload, "registration_id": "JUOG-901", "status": "uncertain"}
        self.assertFalse(self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", current_visit="30d"))
        self.assertEqual(self.calls, [])

        self.st.session_state.clear()
        self.responses = [self.receipt(payload, audit_verified=False)]
        self.assertFalse(self.helper.submit_crf_with_feedback(page="peri", registration_id="JUOG-901", payload=payload, current_visit="30d"))
        self.assertNotIn("peri_sent", self.st.session_state)
        self.assertFalse(self.mail_calls)


if __name__ == "__main__":
    unittest.main()
