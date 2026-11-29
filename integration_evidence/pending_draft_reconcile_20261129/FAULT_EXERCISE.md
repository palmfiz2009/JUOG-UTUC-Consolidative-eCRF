# One-shot UI acknowledgement-loss exercise

The existing isolated app exposes an explicit button only after pinned context verification and loading an owned JUOG-901 / TEST01 draft. The reservation is bound to native session identity, case/visit and formal baseline version; expires after 120 seconds; and can be cancelled. It is off by default and is consumed after exactly one successful, audit-verified section response. It does not modify GAS, payload, UUID, receipt, transport or formal-save routes. The UI receives an explicit failure instead of the verified response, exercising subsequent independent authenticated read reconciliation.

This simulates loss of acknowledgement at the application/UI boundary, not a real TCP disconnection. A failed or denied actual response is never changed into success. Configuration/native-principal change fails closed. Tests cover disabled/off state, single use, identity/session changes, deadline, case/facility/visit/version mismatch and failure preservation.

Regression: Python261 (76+20+43+122), GAS60 integration groups, existing GAS audit regression and14 identity cases; all7 suites exit0. No formal UAT PASS or independent QA approval inferred. Live results are recorded separately.
