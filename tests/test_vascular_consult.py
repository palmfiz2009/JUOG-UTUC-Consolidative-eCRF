from datetime import date
import unittest

from vascular_consult import VASCULAR_RESULTS, vascular_fields, vascular_errors

class TestVascularConsult(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 12, 8)

    def data(self, suspicion="あり", status="実施済", assessment=VASCULAR_RESULTS[0], consulted_on="2026-12-07", opinion="切除可能"):
        return vascular_fields(suspicion, "下大静脈", status, "血管外科", consulted_on, assessment, opinion)

    def test_no_suspicion_discards_hidden_values(self):
        d = self.data(suspicion="なし")
        self.assertFalse(any(v for k,v in d.items() if k != "vessel_suspicion"))
        self.assertEqual(vascular_errors(d,self.today), [])

    def test_unselected(self):
        self.assertTrue(vascular_errors(self.data(suspicion=None),self.today))

    def test_pending(self):
        self.assertTrue(vascular_errors(self.data(status="未実施"),self.today))

    def test_safe_or_conditional(self):
        for result in VASCULAR_RESULTS[:2]:
            self.assertEqual(vascular_errors(self.data(assessment=result),self.today), [])

    def test_unsafe_or_hold(self):
        for result in VASCULAR_RESULTS[2:]:
            self.assertTrue(vascular_errors(self.data(assessment=result),self.today))

    def test_date_and_empty_opinion(self):
        for day in ["2026-12-09", "2026-11-31", ""]:
            self.assertTrue(vascular_errors(self.data(consulted_on=day),self.today))
        self.assertTrue(vascular_errors(self.data(opinion=" "),self.today))
