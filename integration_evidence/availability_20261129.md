# 2026-11-29 isolated app availability and expired ACL

## Actual observations
- Review HEAD checked: 3962878a7d823fe155ecf071349aebb6bc623627; existing fixture branch HEAD: 14b30ce119c166c8e5605c1d9ac516c6e2e86a8d. Neither advanced since the preceding run.
- Opened the existing fixture app https://juog-utuc01-fixture-uat-20261109.streamlit.app/ in a fresh tab. Streamlit displayed “This app has gone to sleep due to inactivity.”
- Clicked the existing “Yes, get this app back up!” control. The app progressed through “Your app is in the oven” to its normal JUOG-UTUC01 isolated CRF heading. No code redeploy, new app or paid service was used.
- The app then correctly stopped on expired native authentication. Used its logout control and the previously authorized Google account chooser to reauthenticate. No credentials were read or changed.
- Fresh app view after Google return showed “本人ACLを確認できません。確認コード：ACL_DENIED”. CRF forms/save controls were absent.
- Independent read of the known isolated Sheet V3_Users found enabled=true, role=facility, facilities=[TEST01], user_id=UAT_TEST01_PI_01, valid_until=2026-11-28T23:59:00+09:00. This deadline is past on 2026-11-29. Native authentication renewal does not renew the facility ACL.

## Actions and boundary
App sleep is resolved. Authorized case editing remains blocked by the expired ACL. A new narrowly scoped extension to 2026-12-06T23:59:00+09:00 was presented to the PI; no response/approval is inferred. Only V3_Users!G2 would change after explicit approval and a fresh row check; principal, issuer, role, facility list, enabled flag and all other settings would remain fixed. Store the old value and approval reference, read back the exact changed cell and unchanged fields, reauthenticate if required, and verify the signed gate before resuming UAT. The expired ACL must not be bypassed in code.

No production/main/other TEST/Stage1/S2-01, clinical CRF data, version or audit records were changed. External mail remains disabled. Existing formal UAT PASS1/BLOCKED73 is not increased by this availability check. No independent QA or whole-suite completion is claimed.
