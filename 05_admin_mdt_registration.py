from __future__ import annotations

from vascular_consult import render_vascular_summary

import hmac
import streamlit as st

from juog_common import _smtp_send, date_str, registry_call, send_email, text, today_jst, valid_email, valid_registration_id

ROLE_LABELS = {
    "radiology": "放射線診断専門医",
    "medical_oncology": "腫瘍内科専門医",
    "urology": "泌尿器科専門医",
}
DECISION_JP = {"ELIGIBLE": "適格", "INELIGIBLE": "不適格", "HOLD": "保留"}
EXPECTED_BACKEND_VERSION = "v2.2.9"


def notify_mdt_final_result(screening_id: str, facility_name: str, decision_label: str, public_reason: str = ""):
    """Notify the three MDT specialists after confirmed finalization.

    The applicant-facing reason may be shared. Internal consensus notes, patient
    identifiers, and independently submitted reviewer details are never emailed.
    """
    try:
        configured = st.secrets["mdt_reviewers"]
    except Exception:
        return False, "MDT委員の通知先が設定されていません。"

    labels = {
        "radiology": "放射線診断専門医",
        "medical_oncology": "腫瘍内科専門医",
        "urology": "泌尿器科専門医",
    }
    recipients = []
    errors = []
    for role, label in labels.items():
        try:
            address = str(configured.get(f"{role}_email") or "").strip()
        except Exception:
            address = ""
        if not valid_email(address):
            errors.append(f"{label}：通知先未設定")
        elif address not in recipients:
            recipients.append(address)
    if errors:
        # Do not send only to a subset if configuration itself is incomplete.
        return False, "／".join(errors)

    subject = f"【JUOG 中央MDT最終判定】【{screening_id}】{decision_label}"
    body = (
        "JUOG-UTUC01 中央MDT最終判定のご連絡\n\n"
        f"MDT受付番号：{screening_id}\n"
        f"申請施設：{facility_name}\n"
        f"最終判定：{decision_label}\n"
    )
    if public_reason:
        body += f"\n申請施設への判定理由：\n{public_reason}\n"
    body += (
        "\n※中央MDTの合意形成記録や各委員の独立判定内容は本メールには含めていません。\n"
        "※診療録番号、患者氏名等は記載していません。\n"
    )

    # One SMTP connection for the full MDT, so a slow mail gateway does not
    # produce three sequential 30-second timeouts after a successful registry write.
    ok, _mail_error = _smtp_send(subject, body, recipients)
    if not ok:
        return False, "MDT委員への通知メール送信に失敗しました。最終判定を再確定せず、事務局で送信履歴を確認してください。"
    return True, ""


st.markdown(
    """
    <style>
    .block-container {max-width: 1180px !important; padding-top: 1.3rem !important; padding-bottom: 5rem !important;}
    h1 {font-size: 27px !important; text-align:center; color:#0F172A; margin-bottom:30px !important;}
    h2 {font-size:16px !important; color:white !important; background:#7C2D12; padding:10px 18px; border-radius:8px; margin-top:24px !important;}
    label {font-weight:600 !important; color:#334155 !important;}
    </style>
    """,
    unsafe_allow_html=True,
)

st.title("JUOG 事務局専用：中央MDT集約・正式登録")
st.caption("3名の独立判定を集約し、中央MDTの合意を確認した後、適格例のみJUOG登録番号を発行します。")


def admin_authenticated() -> bool:
    if st.session_state.get("juog_admin_authenticated"):
        return True
    try:
        expected = str(st.secrets["admin"]["password"])
    except Exception:
        st.error("事務局認証が設定されていません。Streamlit Secrets に [admin] password を設定してください。")
        return False
    with st.form("admin_login"):
        password = st.text_input("事務局パスワード", type="password")
        submitted = st.form_submit_button("ログイン", type="primary", use_container_width=True)
    if submitted:
        if password and hmac.compare_digest(password, expected):
            st.session_state.juog_admin_authenticated = True
            st.rerun()
        else:
            st.error("パスワードが違います。")
    return False


if not admin_authenticated():
    st.stop()

c_logout, _ = st.columns([1, 5])
if c_logout.button("ログアウト"):
    st.session_state.juog_admin_authenticated = False
    st.rerun()

# Backend identity / deployment guard.
# This prevents the admin page from silently using an older Apps Script deployment.
backend = registry_call("backend_info")
if not backend.get("ok"):
    st.error(
        "Backend情報を取得できません。Apps Script が旧デプロイの可能性があります。"
        "最新版を保存後、『デプロイを管理 → 新バージョン → デプロイ』してください。"
    )
    st.code(backend.get("message") or backend.get("error") or "backend_info unavailable")
    st.stop()

backend_version = str(backend.get("backend_version") or "UNKNOWN")
environment = str(backend.get("environment") or "UNKNOWN").upper()
spreadsheet_name = str(backend.get("spreadsheet_name") or "")

if backend_version != EXPECTED_BACKEND_VERSION:
    st.error(
        f"Backend version mismatch：アプリは {EXPECTED_BACKEND_VERSION} を要求していますが、"
        f"接続先は {backend_version} です。正式登録を停止しました。"
    )
    st.stop()

if environment == "TEST":
    st.warning(f"🧪 TEST環境 ｜ Backend {backend_version} ｜ Sheet: {spreadsheet_name}")
elif environment == "PRODUCTION":
    st.success(f"✅ PRODUCTION環境 ｜ Backend {backend_version} ｜ Sheet: {spreadsheet_name}")
else:
    st.error(f"環境種別を判定できません：{environment} ｜ Backend {backend_version} ｜ Sheet: {spreadsheet_name}")
    st.stop()

with st.expander("✉ 仮保存の担当者メールアドレスを変更"):
    st.caption("担当者変更・メールアドレス変更時の救済用です。仮保存内容は消えません。")
    reset_reg_id = st.text_input("JUOG登録番号", placeholder="JUOG-001", key="admin_draft_email_reg_id").strip().upper()
    reset_new_email = st.text_input("新しい担当者メールアドレス*", key="admin_draft_new_email").strip()
    reset_admin_user = st.text_input("記録者（事務局）*", key="admin_draft_email_user")
    reset_confirm = st.checkbox(
        "仮保存の再開用メールアドレスを変更することを確認しました。",
        key="admin_draft_email_confirm",
    )
    if st.button("担当者メールアドレスを変更", key="admin_draft_email_button"):
        reset_errors = []
        if not valid_registration_id(reset_reg_id):
            reset_errors.append("JUOG登録番号を正しく入力してください")
        if not valid_email(reset_new_email):
            reset_errors.append("新しい担当者メールアドレスを正しく入力してください")
        if not text(reset_admin_user):
            reset_errors.append("記録者（事務局）を入力してください")
        if not reset_confirm:
            reset_errors.append("変更の確認チェックが必要です")
        if reset_errors:
            st.error("\n".join(f"・{x}" for x in reset_errors))
        else:
            reset_result = registry_call(
                "update_draft_email",
                {
                    "registration_id": reset_reg_id,
                    "crf_type": "perioperative_30d",
                    "visit": "30d",
                    "new_reporter_email": reset_new_email,
                    "admin_user": text(reset_admin_user),
                },
            )
            if not reset_result.get("ok"):
                st.error("担当者メールアドレスを変更できませんでした：" + str(reset_result.get("message") or reset_result.get("error") or "unknown error"))
            elif not reset_result.get("source_found"):
                st.info("このJUOG登録番号の30日CRF仮保存データはありません。")
            else:
                st.success("仮保存内容を保持したまま、再開用の担当者メールアドレスを変更しました。")
                st.caption(f"以後は {reset_new_email} とJUOG登録番号の組み合わせで再開できます。")

stats = registry_call("stats")
if not stats.get("ok"):
    st.error("中央台帳に接続できません。Apps Script / registry Secrets を確認してください。")
    st.code(stats.get("message") or stats.get("error") or "unknown error")
    st.stop()

m1, m2, m3, m4 = st.columns(4)
m1.metric("正式登録", f"{stats.get('total', 0)} / 42")
m2.metric("cN1", f"{stats.get('cN1', 0)} / 20")
m3.metric("EVP最良効果 SD", f"{stats.get('SD', 0)} / 12")
scr_stats = stats.get("screenings") or {}
m4.metric("MDT審査中/保留", int(scr_stats.get("PENDING", 0)) + int(scr_stats.get("HOLD", 0)))

st.header("1. 症例の選択")
status_label = st.radio(
    "表示",
    ["審査中", "保留", "不適格", "登録済み", "すべて"],
    horizontal=True,
)
status_map = {
    "審査中": "PENDING",
    "保留": "HOLD",
    "不適格": "INELIGIBLE",
    "登録済み": "REGISTERED",
    "すべて": "PENDING,HOLD,INELIGIBLE,REGISTERED",
}
list_result = registry_call("list_screenings", {"statuses": status_map[status_label]})
if not list_result.get("ok"):
    st.error("症例一覧を取得できませんでした。")
    st.code(list_result.get("message") or list_result.get("error") or "unknown error")
    st.stop()

rows = list_result.get("screenings") or []
if not rows:
    st.info("該当症例はありません。")
    st.stop()

status_jp = {"PENDING": "審査中", "HOLD": "保留", "INELIGIBLE": "不適格", "REGISTERED": "登録済み"}
options, row_by_label = [], {}
for r in rows:
    label = (
        f"{r.get('screening_id','')}｜{status_jp.get(r.get('status',''), r.get('status',''))}｜"
        f"{r.get('facility_name','')}｜{r.get('local_subject_code','')}｜"
        f"{r.get('ct','')}/{r.get('cn','')}/{r.get('cm','')}｜Best {r.get('best_effect','')}"
    )
    options.append(label)
    row_by_label[label] = r

selected = row_by_label[st.selectbox("MDT受付番号 / 症例", options)]
screening_id = selected.get("screening_id", "")
detail_result = registry_call("get_screening", {"screening_id": screening_id})
if not detail_result.get("ok"):
    st.error("症例情報を取得できませんでした。")
    st.stop()
case = detail_result.get("screening") or {}

st.header("2. 申請情報")
a1, a2, a3 = st.columns(3)
a1.write(f"**MDT受付番号**  {case.get('screening_id','')}")
a1.write(f"**審査ラウンド**  {case.get('review_round','')}")
a1.write(f"**施設**  {case.get('facility_name','')}")
a1.write(f"**施設内識別コード**  {case.get('local_subject_code','')}")
a2.write(f"**診断時TNM**  {case.get('ct','')} / {case.get('cn','')} / {case.get('cm','')}")
a2.write(f"**EVP最良総合効果**  {case.get('best_effect','')}")
a2.write(f"**施設RECIST**  {case.get('site_recist','')}")
a3.write(f"**予定術式**  {case.get('planned_surgery','') or '—'}")
a3.write(f"**手術予定日**  {case.get('planned_surgery_date','') or '—'}")
a3.write(f"**状態**  {status_jp.get(case.get('status',''), case.get('status',''))}")
render_vascular_summary(st, detail_result.get("vascular_assessment") or {})

if case.get("status") == "REGISTERED":
    st.success(f"正式登録済み：{case.get('registration_id','')}")
    st.stop()
if case.get("status") == "INELIGIBLE":
    st.info("中央MDTで不適格確定済みです。正式登録番号は発行されていません。Screening記録は監査用に保持されます。")
    st.stop()
if case.get("status") == "HOLD":
    st.warning("中央MDTで保留となっています。施設から追加情報が再提出されると、同じMDT受付番号で新しい審査ラウンドが開始されます。")
    st.stop()

reviews_result = registry_call("get_mdt_reviews", {"screening_id": screening_id})
if not reviews_result.get("ok"):
    st.error("MDT判定を取得できませんでした。")
    st.code(reviews_result.get("message") or reviews_result.get("error") or "unknown error")
    st.stop()
reviews = reviews_result.get("reviews") or {}

st.header("3. 3名の独立判定")
cols = st.columns(3)
for col, role in zip(cols, ["radiology", "medical_oncology", "urology"]):
    review = reviews.get(role)
    with col:
        st.markdown(f"**{ROLE_LABELS[role]}**")
        if not review:
            st.warning("未提出")
        else:
            st.success(f"{DECISION_JP.get(review.get('decision'), review.get('decision',''))}")
            st.caption(f"{review.get('reviewer_name','')} / version {review.get('review_version','')} / {review.get('submitted_at','')}")
            if role == "radiology":
                st.write(f"中央RECIST：{review.get('central_recist','')}")
                st.write(f"他臓器浸潤：{review.get('organ_invasion','')}")
                st.write(f"大血管浸潤：{review.get('vessel_invasion','')}")
                st.write(f"cM1：{review.get('cm1_status','')}")
                site_r = str(case.get("site_recist", "") or "").upper()
                central_r = str(review.get("central_recist", "") or "").upper()
                if site_r and central_r:
                    if site_r == central_r:
                        st.success(f"施設RECISTと一致：{site_r}")
                    else:
                        st.warning(f"RECIST判定乖離：施設 {site_r} → 中央 {central_r}")
            elif role == "medical_oncology":
                st.write(f"Grade 3以上AE：{review.get('g3_ae_recovered','')}")
                st.write(f"ECOG：{review.get('ecog_0_1','')}")
                st.write(f"内科的安全性：{review.get('medical_safety','')}")
            else:
                st.write(f"切除可能性：{review.get('technically_resectable','')}")
                st.write(f"外科適応：{review.get('surgery_appropriate','')}")
            if review.get("comment"):
                st.write(f"コメント：{review.get('comment')}")

completed = int(reviews_result.get("completed", 0))
st.progress(completed / 3, text=f"判定提出 {completed}/3")
if not reviews_result.get("all_complete"):
    st.info("3名全員の判定が揃うまで、事務局の最終合意・正式登録はできません。")
    st.stop()

individual = [reviews[r].get("decision") for r in ["radiology", "medical_oncology", "urology"]]
unanimous = len(set(individual)) == 1
radiology_recist = reviews["radiology"].get("central_recist", "")
if unanimous:
    st.success(f"3名の個別判定は一致しています：{DECISION_JP.get(individual[0], individual[0])}")
else:
    st.warning("3名の個別判定が一致していません。中央MDTで協議し、構成委員の合意を形成してください。多数決による自動判定は行いません。")

# Only the final-decision widgets rerun when a field changes; keep the
# authorized case overview and backend preflight visible above the fragment.
# No clinical rules, GAS calls, submission IDs, or notification recipients change.
@st.fragment
def _render_admin_final_decision(
    screening_id: str,
    case: dict,
    individual: list,
    unanimous: bool,
    radiology_recist: str,
):
    st.header("4. 中央MDT最終合意・正式登録")

    # v2.2.8 UI fix:
    # Do not use st.form here. The final MDT controls need immediate reruns so that
    # radio/checkbox state is reflected before the single final submit action.
    widget_suffix = f"{screening_id}_{case.get('review_round')}"

    b1, b2 = st.columns(2)
    with b1:
        mdt_date = st.date_input(
            "中央MDT最終判定日*",
            value=today_jst(),
            max_value=today_jst(),
            key=f"final_mdt_date_{widget_suffix}",
        )
        # A disabled text_input with a stable key can show an old review version.
        # Display the latest server-derived RECIST as text instead of a widget.
        st.write(f"**中央RECIST（放射線診断医判定・最新版）**：{radiology_recist or '—'}")
        site_r = str(case.get("site_recist", "") or "").upper()
        central_r = str(radiology_recist or "").upper()
        if site_r and central_r and site_r != central_r:
            st.warning(f"施設判定 {site_r} と中央判定 {central_r} に乖離があります。適格性に用いるRECISTは中央判定です。")
        elif site_r and central_r:
            st.caption(f"施設判定と中央判定は一致（{central_r}）")

    with b2:
        decision_jp = st.radio(
            "中央MDT最終合意*",
            ["適格（手術適応あり）", "不適格", "保留"],
            index=None,
            key=f"final_decision_{widget_suffix}",
        )
        admin_user = st.text_input(
            "記録者（事務局）*",
            key=f"final_admin_user_{widget_suffix}",
        )

    reason = st.text_area(
        "不適格・保留の理由*" if decision_jp in {"不適格", "保留"} else "理由/備考（任意）",
        key=f"final_reason_{widget_suffix}",
    )

    decision_map = {
        "適格（手術適応あり）": "ELIGIBLE",
        "不適格": "INELIGIBLE",
        "保留": "HOLD",
    }
    selected_decision_code = decision_map.get(decision_jp)

    consensus_note_required = (
        not unanimous
        or (
            selected_decision_code
            and selected_decision_code != individual[0]
        )
    )

    consensus_note = st.text_area(
        "合意形成記録*" if consensus_note_required else "合意形成記録（任意）",
        help="個別判定が不一致だった場合や、最終合意が個別判定と異なる場合は、協議後にどのように合意したかを簡潔に記録してください。",
        key=f"final_consensus_note_{widget_suffix}",
    )

    consensus_confirmed = st.checkbox(
        "中央MDT構成委員3名の合意が得られたことを確認しました。",
        key=f"final_consensus_confirmed_{widget_suffix}",
    )

    formal_confirm = st.checkbox(
        "適格の場合、正式登録してJUOG登録番号を発行することを確認しました。",
        help="適格として正式登録する場合にチェックしてください。不適格・保留ではチェック不要です。",
        key=f"final_formal_confirm_{widget_suffix}",
    )

    submitted = st.button(
        "中央MDT最終判定を確定／正式登録",
        type="primary",
        use_container_width=True,
        key=f"final_submit_{widget_suffix}",
    )

    if submitted:
        errors = []
        if decision_jp is None:
            errors.append("中央MDT最終合意を選択してください")
        if not text(admin_user):
            errors.append("記録者を入力してください")
        if not consensus_confirmed:
            errors.append("3名の合意確認が必要です")
        decision_code = {"適格（手術適応あり）": "ELIGIBLE", "不適格": "INELIGIBLE", "保留": "HOLD"}.get(decision_jp)
        if decision_jp in {"不適格", "保留"} and not text(reason):
            errors.append("不適格・保留の理由を入力してください")
        if (not unanimous or (decision_code and decision_code != individual[0])) and not text(consensus_note):
            errors.append("個別判定と最終合意が一致しないため、合意形成記録が必要です")
        if decision_code == "ELIGIBLE" and radiology_recist not in {"CR", "PR", "SD"}:
            errors.append("適格として正式登録する場合、中央RECISTはCR/PR/SDである必要があります")
        if decision_code == "ELIGIBLE" and not formal_confirm:
            errors.append("正式登録・発番の確認チェックが必要です")

        if errors:
            st.error("\n".join(f"・{x}" for x in errors))
        else:
            result = registry_call(
                "finalize_mdt",
                {
                    "screening_id": screening_id,
                    "mdt_date": date_str(mdt_date),
                    "decision": decision_code,
                    "reason": text(reason),
                    "consensus_note": text(consensus_note),
                    "consensus_confirmed": True,
                    "admin_user": text(admin_user),
                },
            )
            if not result.get("ok"):
                st.error("最終判定を確定できませんでした：" + (result.get("message") or result.get("error") or "unknown error"))
            else:
                reporter_email = case.get("reporter_email", "")
                if decision_code == "ELIGIBLE":
                    registration_id = result.get("registration_id", "")
                    body = f"""【JUOG UTUC_Consolidative 中央MDT結果】
MDT審査受付番号: {screening_id}
施設: {case.get('facility_name','')}
施設内研究対象者識別コード: {case.get('local_subject_code','')}
中央MDT最終判定日: {date_str(mdt_date)}
中央RECIST: {result.get('central_recist', radiology_recist)}
判定: 手術適応あり（適格）

正式登録番号: {registration_id}
登録日: {result.get('registration_date','')}

以後の周術期・90日・定期経過CRFでは、このJUOG登録番号を使用してください。
"""
                    sent, mail_err = send_email(f"【JUOG 正式登録】【{registration_id}】【{case.get('facility_name','')}】", body, reporter_email)
                    st.success(f"正式登録しました：{registration_id}")
                    if result.get("counts_after"):
                        ca = result["counts_after"]
                        st.info(f"登録後集積：全体 {ca.get('total')}例 / cN1 {ca.get('cN1')}例 / SD {ca.get('SD')}例")
                    if not sent:
                        st.warning("正式登録は完了していますが、結果通知メールの送信に失敗しました。JUOG番号は再発行しないでください。")
                        st.code(mail_err or "mail error")
                else:
                    label = "不適格" if decision_code == "INELIGIBLE" else "保留"
                    body = f"""【JUOG UTUC_Consolidative 中央MDT結果】
MDT審査受付番号: {screening_id}
施設: {case.get('facility_name','')}
施設内研究対象者識別コード: {case.get('local_subject_code','')}
中央MDT最終判定日: {date_str(mdt_date)}
中央RECIST: {result.get('central_recist', radiology_recist)}
判定: {label}
理由: {text(reason)}

JUOG正式登録番号は発行されていません。
"""
                    if decision_code == "INELIGIBLE":
                        body += (
                            "\n今回はご登録に至りませんでしたが、今後も適応となる症例がございましたら、"
                            "ぜひご紹介いただけますと幸いです。\n"
                        )
                    sent, mail_err = send_email(f"【JUOG MDT結果】【{screening_id}】【{label}】", body, reporter_email)
                    if decision_code == "INELIGIBLE":
                        st.success("不適格として確定しました。正式登録番号は発行されていません。Screening記録は保持されます。")
                    else:
                        st.success("保留として確定しました。追加情報再提出後に新しい審査ラウンドで再審査できます。")
                    if not sent:
                        st.warning("判定記録は完了していますが、結果通知メールの送信に失敗しました。")
                        st.code(mail_err or "mail error")
                # Final status is already committed in GAS. A mail issue must never
                # trigger a second finalize_mdt submission or a new registration ID.
                mdt_label = "適格" if decision_code == "ELIGIBLE" else ("不適格" if decision_code == "INELIGIBLE" else "保留")
                mdt_ok, mdt_error = notify_mdt_final_result(
                    screening_id, str(case.get("facility_name") or ""), mdt_label,
                    text(reason) if decision_code != "ELIGIBLE" else "",
                )
                if mdt_ok:
                    st.success("中央MDT委員3名への最終判定通知を送信しました。")
                else:
                    st.warning("最終判定は確定済みですが、中央MDT委員へのメール通知を完了できませんでした。")
                    st.caption(mdt_error)


_render_admin_final_decision(screening_id, case, individual, unanimous, radiology_recist)
