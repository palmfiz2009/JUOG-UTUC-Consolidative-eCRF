"""Additive MDT screening consultation fields; no new exclusion criteria."""
from datetime import date

VASCULAR_RESULTS = [
    "安全に切除可能",
    "血管合併切除・再建等を条件に安全に切除可能",
    "切除不能・手術リスクが高い",
    "判断保留",
]
VASCULAR_LABELS = {
    "vessel_site": "浸潤が疑われる血管",
    "vessel_consult_status": "コンサルト状況",
    "vessel_department": "コンサルト先の診療科",
    "vessel_consult_date": "コンサルト実施日",
    "vessel_assessment": "専門診療科による評価",
    "vessel_opinion": "専門診療科の見解・補足事項",
}

def vascular_fields(suspicion, site, status, department, consulted_on, assessment, opinion):
    vals = (site, status, department, consulted_on, assessment, opinion)
    out = {"vessel_suspicion": suspicion}
    out.update({k: str(v or "").strip() if suspicion == "あり" else ""
                for k, v in zip(VASCULAR_LABELS, vals)})
    if out["vessel_consult_status"] != "実施済":
        for k in ("vessel_department", "vessel_consult_date", "vessel_assessment", "vessel_opinion"):
            out[k] = ""
    return out

def vascular_errors(data, today):
    suspicion = data.get("vessel_suspicion")
    if suspicion not in ("なし", "あり"):
        return ["画像上の血管浸潤の疑いを選択してください"]
    if suspicion == "なし":
        return []
    errors = []
    for key, label in VASCULAR_LABELS.items():
        if not str(data.get(key) or "").strip():
            errors.append(label + "を入力してください")
    if data.get("vessel_consult_status") != "実施済":
        errors.append("専門診療科へのコンサルトが必要です")
    if data.get("vessel_assessment") not in VASCULAR_RESULTS[:2]:
        errors.append("安全に切除可能であることを確認してください")
    try:
        d = date.fromisoformat(str(data.get("vessel_consult_date") or ""))
        if d.isoformat() != data.get("vessel_consult_date") or d > today:
            raise ValueError
    except ValueError:
        errors.append("コンサルト実施日を確認してください")
    return errors

def render_vascular_summary(st, data):
    st.markdown("**血管手術を専門とする診療科の見解（申請施設の情報）**")
    suspicion = data.get("vessel_suspicion")
    st.write("画像上の血管浸潤の疑い：" + str(suspicion or "未収集・未確認"))
    if suspicion == "あり":
        for key, label in VASCULAR_LABELS.items():
            st.text(label + "：" + str(data.get(key) or "未記載"))
