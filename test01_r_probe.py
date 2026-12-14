"""Optional page for an approved TEST01 runner. Never import into production."""

import copy
import json
import re

import isolated_crf_adapter as adapter


CASE = "JUOG-901"
VISITS = (
    ("perioperative_30d", "30d"), ("day90", "90d"),
    *tuple(("followup", f"{month}m") for month in (6, 9, 12, 15, 18, 21, 24)),
)
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class ProbeStopped(Exception):
    """A fixed diagnostic code. Never place raw responses in this exception."""


def require(condition, code):
    if not condition:
        raise ProbeStopped(code)


def read_receipt(st, query):
    key = "|".join((CASE, query["crf_type"], query["visit"]))
    status = adapter.call(st, "recovery_status", query)
    recovery = status.get("recovery", {})
    require(status.get("ok") is True and recovery.get("state") == "SAVED"
            and recovery.get("record_key") == key, "COMMITTED_STATUS_REQUIRED")
    read = adapter.call(st, "read_crf", query)
    version = read.get("record_version")
    require(read.get("ok") is True and read.get("record_key") == key
            and type(version) is int and version > 0, "FORMAL_READ_REQUIRED")
    rows = read.get("records", [])
    require(isinstance(rows, list) and len(rows) == version, "VERSION_COUNT_MISMATCH")
    current = [row for row in rows if int(row["record_version"]) == version]
    require(len(current) == 1, "CURRENT_VERSION_NOT_UNIQUE")
    row = current[0]
    submission = row.get("submission_id", "")
    require(isinstance(submission, str) and UUID.fullmatch(submission), "UUID_NOT_CANONICAL")
    matches = [item for item in recovery.get("operations", []) if item.get("uuid") == submission]
    require(len(matches) == 1 and matches[0].get("state") == "SAVED"
            and matches[0].get("audit_verified") is True
            and matches[0].get("version") == version, "AUDIT_VERIFIED_RECEIPT_REQUIRED")
    body = json.loads(row["payload_json"])
    require(body.get("record_key") == key and body.get("submission_id") == submission
            and all(body.get(name) == value for name, value in query.items())
            and body.get("reporter_email") == "fictional@example.invalid"
            and isinstance(body.get("data"), dict) and bool(body["data"]),
            "CANONICAL_FIXTURE_PAYLOAD_REQUIRED")
    return version, body, rows, recovery["operations"]


def replay_visit(st, actor, query):
    version, body, rows_before, journal_before = read_receipt(st, query)
    changed = copy.deepcopy(body)
    changed["data"]["note"] = "TEST01 UUID replay probe changed content"
    require(changed != body, "UNCHANGED_NEGATIVE_CONTROL")

    def send(candidate):
        require(adapter.actor_key(st) == actor, "PRINCIPAL_CHANGED")
        require(not st.session_state.get("auth_connect_halted")
                and not st.session_state.get("_assertion_recheck_required")
                and not st.session_state.get("_recovery_blocks_new")
                and not adapter.draft_writes_blocked(st.session_state, query),
                "EXISTING_SAFETY_STOP")
        native, config = adapter.context(st)
        # Use the original optimistic Version, which is part of the committed
        # action. The gateway still checks live ACL, ownership, signature and
        # the server-held digest. The configured live signer is reused unchanged.
        result = adapter._request("save_crf", config["url"], native, {
            "payload": candidate, "expected_record_version": version - 1,
            "staged_save": True,
        }, 30)
        if result.get("ok") is True:
            require(result.get("spreadsheet_id") == adapter.SHEET
                    and result.get("script_id") == adapter.SCRIPT
                    and result.get("integration_stage") == adapter.STAGE
                    and result.get("generation") == config["generation"]
                    and result.get("facility_code") == "TEST01"
                    and result.get("role") == "facility", "SAVE_RECEIPT_BINDING_MISMATCH")
        return result

    for _ in range(2):
        result = send(body)
        require(result.get("ok") is True and result.get("existing") is True
                and result.get("audit_verified") is True
                and result.get("record_version") == version
                and result.get("record_key") == body["record_key"]
                and result.get("submission_id") == body["submission_id"],
                "MATCHING_REPLAY_RECEIPT_REQUIRED")
    rejected = send(changed)
    require(rejected.get("ok") is not True and rejected.get("error") == "SUBMISSION_ID_CONFLICT",
            "EXPECTED_CONTENT_CONFLICT_NOT_OBSERVED")
    after, _, rows_after, journal_after = read_receipt(st, query)
    require(after == version and rows_after == rows_before and journal_after == journal_before,
            "FORMAL_READBACK_CHANGED")
    return {
        "visit": query["visit"], "version": version, "samePayloadReplays": 2,
        "changedPayload": "SUBMISSION_ID_CONFLICT", "formalReadbackUnchanged": True,
        "browserDoubleClickVerified": False, "notificationBoundaryVerified": False,
    }


def render(st, approved_reference):
    # The reviewed runner entry point supplies its fixed approval reference.
    # A Streamlit secret belonging to that same isolated installation must match.
    if (not isinstance(approved_reference, str) or not approved_reference.strip()
            or st.secrets.get("test01_r_uat", {}).get("approval_ref") != approved_reference):
        st.error("隔離再送試験の配備承認を確認できません。")
        return
    st.title("TEST01 正式UUID再送試験")
    state = st.session_state
    run_key, result_key = "_test01_r_running", "_test01_r_progress"
    results = state.setdefault(result_key, {})
    if st.button("全9時点の未完了試験を実行", disabled=bool(state.get(run_key))):
        state[run_key] = True
        try:
            actor = adapter.actor_key(st)
            opened = adapter.call(st, "ui_context", {})
            require(opened.get("ok") is True and opened.get("facilities") == ["TEST01"]
                    and opened.get("business_writes_allowed") is True, "TEST01_AUTH_REQUIRED")
            # Shares the normal principal lock. The GAS writer lock and
            # every live authorization check still execute for each request.
            with adapter._actor_lock(actor):
                for crf_type, visit in VISITS:
                    if results.get(visit, {}).get("formalReadbackUnchanged") is True:
                        continue
                    target = dict(registration_id=CASE, facility_code="TEST01",
                                  crf_type=crf_type, visit=visit)
                    try:
                        results[visit] = replay_visit(st, actor, target)
                    except ProbeStopped as error:
                        results[visit] = {"visit": visit, "status": str(error)}
                        if str(error) in {
                            "FORMAL_READBACK_CHANGED", "PRINCIPAL_CHANGED", "EXISTING_SAFETY_STOP",
                            "MATCHING_REPLAY_RECEIPT_REQUIRED", "EXPECTED_CONTENT_CONFLICT_NOT_OBSERVED",
                            "SAVE_RECEIPT_BINDING_MISMATCH",
                        }:
                            break
                    except Exception:
                        results[visit] = {"visit": visit, "status": "RESULT_UNCONFIRMED"}
                        break
        except Exception:
            st.error("既存の隔離本人認証または実行条件を確認できません。")
        finally:
            state[run_key] = False
    st.json(results)
    st.download_button("検証結果を保存", json.dumps(results, ensure_ascii=False, indent=2),
                       file_name="TEST01-R-runtime.json", mime="application/json")
