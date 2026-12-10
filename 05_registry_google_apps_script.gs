/**
 * JUOG UTUC_Consolidative central eCRF service (v2.2.9)
 * Google Apps Script Web App bound to a dedicated Google Sheet.
 *
 * Workflow:
 *   Facility screening CRF -> Screening ID (JUOG-SCR-001...)
 *   -> independent reviews by radiology / medical oncology / urology
 *   -> study-office confirmation of MDT consensus
 *   -> only ELIGIBLE cases receive JUOG-001, JUOG-002... registration IDs
 *   -> subsequent eCRFs are stored append-only in dedicated Google Sheet tabs.
 *
 * Privacy: do NOT store name, MRN, address, or full DOB in this spreadsheet.
 */

const REGISTRY_SHEET = 'Registry';
const SCREENING_SHEET = 'Screening';
const SCREENING_CRF_SHEET = 'ScreeningCRF';
const SCREENING_AUDIT_SHEET = 'ScreeningAudit';
const MDT_REVIEW_SHEET = 'MDTReviews';
const CRF_30D_SHEET = 'CRF_30d';
const CRF_90D_SHEET = 'CRF_90d';
const CRF_FOLLOWUP_SHEET = 'CRF_Followup';
const CRF_AUDIT_SHEET = 'CRFSubmissionAudit';
const CRF_DRAFT_SHEET = 'CRF_Drafts';
const SETTINGS_SHEET = 'Settings';
const TIMEZONE = 'Asia/Tokyo';
const BACKEND_VERSION = 'v2.2.9';

const REVIEWER_ROLES = ['radiology', 'medical_oncology', 'urology'];

const REGISTRY_HEADERS = [
  'registered_at', 'registration_id', 'status',
  'facility_code', 'facility_name', 'local_subject_code',
  'reporter_email', 'consent_date', 'mdt_date', 'cN', 'best_effect',
  'site_recist', 'screening_id', 'central_recist', 'recist_concordance'
];

const SCREENING_HEADERS = [
  'screening_id', 'created_at', 'updated_at', 'status', 'review_round',
  'facility_code', 'facility_name', 'local_subject_code', 'reporter_email',
  'submission_id', 'consent_date', 'cT', 'cN', 'cM', 'best_effect', 'site_recist',
  'planned_surgery', 'planned_surgery_date',
  'mdt_date', 'central_recist', 'recist_concordance', 'mdt_decision', 'mdt_reason', 'consensus_note',
  'registration_id', 'registered_at', 'admin_user'
];

const SCREENING_AUDIT_HEADERS = [
  'timestamp', 'screening_id', 'review_round', 'action', 'status_after',
  'facility_code', 'local_subject_code', 'submission_id',
  'mdt_date', 'site_recist', 'central_recist', 'recist_concordance', 'mdt_decision', 'mdt_reason', 'consensus_note',
  'registration_id', 'admin_user'
];

const MDT_REVIEW_HEADERS = [
  'review_id', 'submitted_at', 'screening_id', 'review_round',
  'reviewer_role', 'reviewer_name', 'review_version', 'is_correction', 'correction_reason',
  'decision', 'comment',
  'central_recist', 'organ_invasion', 'vessel_invasion', 'cm1_status',
  'g3_ae_recovered', 'ecog_0_1', 'medical_safety',
  'technically_resectable', 'surgery_appropriate'
];

const CRF_BASE_HEADERS = [
  'saved_at', 'record_version', 'submission_id', 'record_key', 'submission_kind',
  'correction_reason', 'submitted_at', 'registration_id', 'facility_code',
  'facility_name', 'reporter_email', 'crf_type', 'visit', 'schema_version',
  'study_code', 'payload_json'
];

const CRF_AUDIT_HEADERS = [
  'saved_at', 'sheet_name', 'record_key', 'record_version', 'submission_id',
  'submission_kind', 'registration_id', 'facility_code'
];

const CRF_DRAFT_HEADERS = [
  'draft_key', 'updated_at', 'registration_id', 'crf_type', 'visit',
  'facility_code', 'facility_name', 'reporter_email', 'schema_version', 'draft_json',
  'resume_code_hash', 'failed_attempts', 'locked_until',
  'code_reset_at', 'code_reset_by', 'email_reset_at', 'email_reset_by'
];

function setupRegistry() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Run setupRegistry from a script bound to the registry spreadsheet.');

  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('JUOG_API_TOKEN')) {
    props.setProperty('JUOG_API_TOKEN', Utilities.getUuid() + Utilities.getUuid());
  }
  if (!props.getProperty('DRAFT_CODE_PEPPER')) {
    props.setProperty('DRAFT_CODE_PEPPER', Utilities.getUuid() + Utilities.getUuid());
  }

  ensureSheetHeaders_(ss, REGISTRY_SHEET, REGISTRY_HEADERS);
  const screening = ensureSheetHeaders_(ss, SCREENING_SHEET, SCREENING_HEADERS);
  ensureSheetHeaders_(ss, SCREENING_AUDIT_SHEET, SCREENING_AUDIT_HEADERS);
  ensureSheetHeaders_(ss, MDT_REVIEW_SHEET, MDT_REVIEW_HEADERS);
  ensureSheetHeaders_(ss, SCREENING_CRF_SHEET, CRF_BASE_HEADERS);
  ensureSheetHeaders_(ss, CRF_30D_SHEET, CRF_BASE_HEADERS);
  ensureSheetHeaders_(ss, CRF_90D_SHEET, CRF_BASE_HEADERS);
  ensureSheetHeaders_(ss, CRF_FOLLOWUP_SHEET, CRF_BASE_HEADERS);
  ensureSheetHeaders_(ss, CRF_AUDIT_SHEET, CRF_AUDIT_HEADERS);
  ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);

  // Migrate existing v2.1 screening rows to review round 1.
  const values = screening.getDataRange().getValues();
  if (values.length > 1) {
    const idx = headerIndex_(values[0]);
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][idx.screening_id] || '').trim() && !String(values[r][idx.review_round] || '').trim()) {
        screening.getRange(r + 1, idx.review_round + 1).setValue(1);
      }
    }
  }

  let settings = ss.getSheetByName(SETTINGS_SHEET);
  if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() === 0) {
    settings.appendRow(['key', 'value']);
    settings.setFrozenRows(1);
  }
  ensureSetting_(settings, 'TOTAL_MAX', '42');
  ensureSetting_(settings, 'ALLOW_TOTAL_AFTER_MAX', 'FALSE');
  ensureSetting_(settings, 'CN1_MAX', '20');
  ensureSetting_(settings, 'SD_HOLD_THRESHOLD', '12');
  ensureSetting_(settings, 'ALLOW_SD_AFTER_THRESHOLD', 'FALSE');
  ensureSetting_(settings, 'ALLOW_LEGACY_DIRECT_REGISTER', 'FALSE');

  // v2.2.1: backfill site/central RECIST concordance for already registered cases when possible.
  backfillRecistFields_();

  SpreadsheetApp.flush();
  Logger.log('SPREADSHEET_ID=' + ss.getId());
  Logger.log('JUOG_API_TOKEN configured (value hidden)');
}

function rotateApiToken() {
  const token = Utilities.getUuid() + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('JUOG_API_TOKEN', token);
  Logger.log('JUOG_API_TOKEN rotated (value hidden)');
}

// v2.2.8: server-side action-level role authorization (secret keys must be configured separately).
// Role keys are set in GAS Script Properties, and NOT committed to GitHub.
function authorizeJuogAction_(action, actor, payload, props) {
  const adminOnly = ['list_screenings', 'get_screening', 'finalize_mdt',
    'reset_draft_code', 'update_draft_email', 'stats'];
  const reviewerOnly = ['list_review_cases', 'get_screening_crf',
    'get_own_review', 'submit_mdt_review'];
  const both = ['get_mdt_reviews'];
  if (adminOnly.indexOf(action) < 0 && reviewerOnly.indexOf(action) < 0 && both.indexOf(action) < 0) {
    return {ok:true, kind:'facility'};
  }
  if (!actor || typeof actor !== 'object' || Array.isArray(actor)) {
    return {ok:false, error:'ROLE_AUTH_REQUIRED'};
  }
  const kind = String(actor.kind || '');
  const actualKey = String(actor.key || '');
  let expectedKey = '';
  if (kind === 'admin') {
    if (reviewerOnly.indexOf(action) >= 0) return {ok:false, error:'ROLE_NOT_ALLOWED'};
    expectedKey = String(props.getProperty('JUOG_ADMIN_ACTION_TOKEN') || '');
  } else if (kind === 'reviewer') {
    if (adminOnly.indexOf(action) >= 0) return {ok:false, error:'ROLE_NOT_ALLOWED'};
    const role = String(actor.role || '');
    if (REVIEWER_ROLES.indexOf(role) < 0) return {ok:false, error:'ROLE_NOT_ALLOWED'};
    if (['list_review_cases', 'get_own_review', 'submit_mdt_review'].indexOf(action) >= 0 &&
        String((payload || {}).reviewer_role || '') !== role) {
      return {ok:false, error:'REVIEWER_ROLE_MISMATCH'};
    }
    expectedKey = String(props.getProperty('JUOG_REVIEWER_' + role.toUpperCase() + '_ACTION_TOKEN') || '');
  } else {
    return {ok:false, error:'ROLE_AUTH_REQUIRED'};
  }
  if (!expectedKey) return {ok:false, error:'ROLE_AUTH_NOT_CONFIGURED'};
  if (!actualKey || actualKey !== expectedKey) return {ok:false, error:'ROLE_AUTH_FAILED'};
  return {ok:true, kind:kind, role:kind === 'reviewer' ? String(actor.role) : ''};
}

// Reviewer notification screens may see submission counts, not other reviewers' clinical judgments.
function reviewerMdtProgressOnly_(result) {
  if (!result || !result.ok) return result;
  const statuses = {};
  REVIEWER_ROLES.forEach(function(role) {
    statuses[role] = result.reviews && result.reviews[role] ? {submitted:true} : null;
  });
  return {
    ok:true, screening_id:result.screening_id, review_round:result.review_round,
    completed:result.completed, required:result.required,
    all_complete:result.all_complete, reviews:statuses
  };
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    if (!body.token || body.token !== props.getProperty('JUOG_API_TOKEN')) {
      return jsonResponse_({ok: false, error: 'UNAUTHORIZED'});
    }
    const action = String(body.action || '');
    const payload = body.payload || {};
    const scope = authorizeJuogAction_(action, body.actor_auth, payload, props);
    if (!scope.ok) return jsonResponse_(scope);

    if (action === 'submit_screening') return jsonResponse_(submitScreening_(payload));
    if (action === 'list_screenings') return jsonResponse_(listScreenings_(payload));
    if (action === 'list_review_cases') return jsonResponse_(listReviewCases_(payload));
    if (action === 'get_screening') return jsonResponse_(getScreening_(payload));
    if (action === 'get_screening_crf') return jsonResponse_(getScreeningCrf_(payload));
    if (action === 'get_own_review') return jsonResponse_(getOwnReview_(payload));
    if (action === 'submit_mdt_review') return jsonResponse_(submitMdtReview_(payload));
    if (action === 'get_mdt_reviews') {
      const result = getMdtReviews_(payload);
      return jsonResponse_(scope.kind === 'reviewer' ? reviewerMdtProgressOnly_(result) : result);
    }
    if (action === 'finalize_mdt') return jsonResponse_(finalizeMdt_(payload));
    if (action === 'save_crf') return jsonResponse_(saveCrf_(payload));
    if (action === 'save_screening_draft') return jsonResponse_(saveScreeningDraft_(payload));
    if (action === 'get_screening_draft') return jsonResponse_(getScreeningDraft_(payload));
    if (action === 'delete_screening_draft') return jsonResponse_(deleteScreeningDraft_(payload));
    if (action === 'save_draft') return jsonResponse_(saveDraft_(payload));
    if (action === 'get_draft') return jsonResponse_(getDraft_(payload));
    if (action === 'delete_draft') return jsonResponse_(deleteDraft_(payload));
    if (action === 'reset_draft_code') return jsonResponse_(resetDraftCode_(payload));
    if (action === 'update_draft_email') return jsonResponse_(updateDraftEmail_(payload));
    if (action === 'get_crf_linkage') return jsonResponse_(getCrfLinkage_(payload));
    if (action === 'validate') return jsonResponse_(validateSubject_(payload));
    if (action === 'backend_info') return jsonResponse_(getBackendInfo_());
    if (action === 'stats') return jsonResponse_(getStats_());
    if (action === 'register') return jsonResponse_(legacyRegister_(payload));

    return jsonResponse_({ok: false, error: 'UNKNOWN_ACTION'});
  } catch (err) {
    return jsonResponse_({ok: false, error: 'SERVER_ERROR'});
  }
}


/** Look up the uncoerced subject code in the submitted, append-only CRF JSON.
 * The Screening sheet can silently change "01" into numeric 1. */
function screeningOriginalSubjectCodes_(ids) {
  const requested = new Set(ids.map(x => String(x || '').trim().toUpperCase()));
  const found = {}, conflict = new Set();
  if (!requested.size) return {found:found, conflict:conflict};
  const sh = getSpreadsheet_().getSheetByName(SCREENING_CRF_SHEET);
  if (!sh || sh.getLastRow() < 2) return {found:found, conflict:conflict};
  const rows = sh.getDataRange().getValues(), idx = headerIndex_(rows[0]);
  if (idx.screening_id === undefined || idx.payload_json === undefined)
    return {found:found, conflict:conflict};
  rows.slice(1).forEach(row => {
    const id = String(row[idx.screening_id] || '').trim().toUpperCase();
    if (!requested.has(id)) return;
    try {
      const payload = JSON.parse(String(row[idx.payload_json] || '{}'));
      const code = String(payload.local_subject_code ||
        (payload.data || {}).local_subject_code || '').trim();
      if (!code || (Object.prototype.hasOwnProperty.call(found, id) && found[id] !== code))
        conflict.add(id);
      else found[id] = code;
    } catch (_e) { conflict.add(id); }
  });
  return {found:found, conflict:conflict};
}

/** Select the existing active JUOG-SCR ID; never recycle a VOID or create a
 * new identifier while an ambiguous historical identifier is unresolved. */
function findScreeningIdentity_(rows, idx, facilityRaw, subjectRaw) {
  const facility = String(facilityRaw || '').trim().toUpperCase();
  const subject = String(subjectRaw || '').trim();
  const numberLike = /^\d+$/.test(subject);
  const compact = value => String(value).replace(/^0+(?=\d)/, '');
  const hits = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (String(row[idx.facility_code] || '').trim().toUpperCase() !== facility) continue;
    const stored = String(row[idx.local_subject_code] ?? '').trim();
    if (stored !== subject &&
        !(numberLike && /^\d+$/.test(stored) && compact(stored) === compact(subject))) continue;
    hits.push({rowNo:r+1, row:row, stored:stored,
      id:String(row[idx.screening_id] || '').trim().toUpperCase()});
  }
  if (!hits.length) return {rowNo:0};
  const numeric = hits.filter(x => numberLike && /^\d+$/.test(x.stored));
  const originals = screeningOriginalSubjectCodes_(numeric.map(x => x.id));
  const matches = [];
  for (const hit of hits) {
    if (numberLike && /^\d+$/.test(hit.stored)) {
      if (originals.conflict.has(hit.id) || !Object.prototype.hasOwnProperty.call(originals.found, hit.id))
        return {error:'SCREENING_IDENTITY_UNVERIFIABLE', screening_id:hit.id};
      if (originals.found[hit.id] !== subject) continue;
    }
    matches.push(hit);
  }
  if (!matches.length) return {rowNo:0};
  const active = matches.filter(x => String(x.row[idx.status] || 'PENDING').toUpperCase() !== 'VOID');
  if (active.length > 1) return {error:'DUPLICATE_ACTIVE_SCREENING_IDENTITY'};
  if (!active.length) return {error:'SCREENING_IDENTITY_VOIDED',
    screening_id:matches[matches.length-1].id};
  const hit = active[0];
  return {rowNo:hit.rowNo, screening_id:hit.id,
    review_round:parseInt(hit.row[idx.review_round] || '1', 10) || 1,
    status:String(hit.row[idx.status] || 'PENDING').toUpperCase()};
}

function submitScreening_(p) {
  const required = [
    'facility_code', 'facility_name', 'local_subject_code', 'reporter_email',
    'submission_id', 'consent_date', 'ct', 'cn', 'cm', 'best_effect', 'site_recist'
  ];
  const missing = required.filter(k => !String(p[k] || '').trim());
  if (missing.length) return {ok: false, error: 'MISSING_FIELDS', message: missing.join(', ')};
  if (!p.crf_payload || typeof p.crf_payload !== 'object') {
    return {ok: false, error: 'MISSING_CRF_PAYLOAD', message: 'screening CRF snapshot is required'};
  }
  if (containsDirectIdentifier_(p.crf_payload)) return {ok:false, error:'DIRECT_IDENTIFIER_NOT_ALLOWED'};
  const hardCheck = validateScreeningHardStops_(p);
  if (!hardCheck.ok) return hardCheck;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok: false, error: 'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const screenSh = ss.getSheetByName(SCREENING_SHEET);
    const regSh = ss.getSheetByName(REGISTRY_SHEET);
    const auditSh = ss.getSheetByName(SCREENING_AUDIT_SHEET);

    const regValues = regSh.getDataRange().getValues();
    const regIdx = headerIndex_(regValues[0]);
    for (let r = 1; r < regValues.length; r++) {
      const row = regValues[r];
      if (String(row[regIdx.facility_code]) === String(p.facility_code) &&
          String(row[regIdx.local_subject_code]) === String(p.local_subject_code) &&
          String(row[regIdx.status] || 'ACTIVE') !== 'VOID') {
        return {ok: false, error: 'ALREADY_REGISTERED', message: 'この症例はすでに正式登録されています', registration_id: String(row[regIdx.registration_id])};
      }
    }

    const values = screenSh.getDataRange().getValues();
    const idx = headerIndex_(values[0]);

    // Idempotency for network retry.
    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      if (String(row[idx.submission_id]) === String(p.submission_id)) {
        // The same submission UUID may be retried after Screening was written
        // but before ScreeningCRF was appended. In that case the original JSON
        // snapshot is missing, so use this UUID + facility + candidate subject
        // text check instead of requiring that missing snapshot.
        const sameFacility = String(row[idx.facility_code] || '').trim().toUpperCase() ===
          String(p.facility_code || '').trim().toUpperCase();
        const storedCode = String(row[idx.local_subject_code] ?? '').trim();
        const suppliedCode = String(p.local_subject_code ?? '').trim();
        const numericAlias = /^\d+$/.test(storedCode) && /^\d+$/.test(suppliedCode) &&
          storedCode.replace(/^0+(?=\d)/, '') === suppliedCode.replace(/^0+(?=\d)/, '');
        if (!sameFacility || !(storedCode === suppliedCode || numericAlias)) {
          return {ok:false, error:'SUBMISSION_ID_IDENTITY_MISMATCH'};
        }
        const existingScreeningId = String(row[idx.screening_id]);
        const currentApplicant = String(row[idx.reporter_email] || '').trim().toLowerCase();
        if (currentApplicant && currentApplicant !== String(p.reporter_email || '').trim().toLowerCase())
          return {ok:false, error:'REPORTER_EMAIL_MISMATCH', screening_id:existingScreeningId};
        const existingRound = parseInt(row[idx.review_round] || '1', 10) || 1;
        if (!submissionExistsInSheet_(SCREENING_CRF_SHEET, String(p.submission_id))) {
          const retryPayload = JSON.parse(JSON.stringify(p.crf_payload));
          retryPayload.screening_id = existingScreeningId;
          retryPayload.review_round = existingRound;
          const retrySave = savePayloadToSheet_(SCREENING_CRF_SHEET, retryPayload, false);
          if (!retrySave.ok) return {ok: false, error: 'SCREENING_CRF_SAVE_FAILED', message: retrySave.message || retrySave.error};
        }
        return {ok: true, existing: true, submission_replay: true, screening_id: existingScreeningId, review_round: existingRound, status: String(row[idx.status]), registration_id: String(row[idx.registration_id] || '')};
      }
    }

    // Reuse a single screening ID for this facility and original subject code.
    const identity = findScreeningIdentity_(values, idx, p.facility_code, p.local_subject_code);
    if (identity.error) return {ok:false, error:identity.error,
      screening_id:identity.screening_id || '',
      message:'既存のMDT受付番号と識別コードを事務局で確認してください。新しい番号は発行していません。'};
    const existingRow = identity.rowNo || -1;
    const oldRound = identity.review_round || 0;
    if (existingRow > 0) {
      const currentApplicant = String(values[existingRow - 1][idx.reporter_email] || '').trim().toLowerCase();
      if (currentApplicant && currentApplicant !== String(p.reporter_email || '').trim().toLowerCase()) {
        return {ok:false, error:'REPORTER_EMAIL_MISMATCH',
          screening_id:identity.screening_id,
          message:'既存の申請者メールアドレスと一致しません。変更が必要な場合は事務局にご相談ください。'};
      }
    }
    if (identity.status === 'REGISTERED') return {ok:false, error:'ALREADY_REGISTERED',
      registration_id:String(values[existingRow-1][idx.registration_id] || ''),
      screening_id:identity.screening_id};
    if (identity.status === 'INELIGIBLE') return {ok:false, error:'SCREENING_CLOSED',
      message:'中央MDTで不適格確定済みです。再申請については事務局にご相談ください。',
      screening_id:identity.screening_id};

    const now = new Date();
    let screeningId;
    let reviewRound;
    if (existingRow > 0) {
      screeningId = String(screenSh.getRange(existingRow, idx.screening_id + 1).getValue());
      reviewRound = oldRound + 1;
      setByHeader_(screenSh, existingRow, idx, {
        updated_at: now, status: 'PENDING', review_round: reviewRound,
        facility_name: String(p.facility_name), reporter_email: String(p.reporter_email), submission_id: String(p.submission_id),
        consent_date: String(p.consent_date), cT: String(p.ct), cN: String(p.cn), cM: String(p.cm),
        best_effect: String(p.best_effect), site_recist: String(p.site_recist),
        planned_surgery: String(p.planned_surgery || ''), planned_surgery_date: String(p.planned_surgery_date || ''),
        mdt_date: '', central_recist: '', mdt_decision: '', mdt_reason: '', consensus_note: '',
        registration_id: '', registered_at: '', admin_user: ''
      });
    } else {
      screeningId = nextScreeningId_(values, idx);
      reviewRound = 1;
      // Preserve leading zeros when new identifiers are written to Sheets.
      screenSh.getRange(screenSh.getLastRow() + 1, idx.local_subject_code + 1).setNumberFormat('@');
      appendByHeaders_(screenSh, {
        screening_id: screeningId, created_at: now, updated_at: now, status: 'PENDING', review_round: reviewRound,
        facility_code: String(p.facility_code), facility_name: String(p.facility_name), local_subject_code: String(p.local_subject_code),
        reporter_email: String(p.reporter_email), submission_id: String(p.submission_id), consent_date: String(p.consent_date),
        cT: String(p.ct), cN: String(p.cn), cM: String(p.cm), best_effect: String(p.best_effect), site_recist: String(p.site_recist),
        planned_surgery: String(p.planned_surgery || ''), planned_surgery_date: String(p.planned_surgery_date || '')
      });
    }

    const crfPayload = JSON.parse(JSON.stringify(p.crf_payload));
    crfPayload.screening_id = screeningId;
    crfPayload.review_round = reviewRound;
    const crfSave = savePayloadToSheet_(SCREENING_CRF_SHEET, crfPayload, false);
    if (!crfSave.ok) throw new Error('SCREENING_CRF_SAVE_FAILED: ' + (crfSave.message || crfSave.error || 'unknown'));

    appendByHeaders_(auditSh, {
      timestamp: now, screening_id: screeningId, review_round: reviewRound,
      action: existingRow > 0 ? 'SCREENING_RESUBMIT' : 'SCREENING_SUBMIT', status_after: 'PENDING',
      facility_code: String(p.facility_code), local_subject_code: String(p.local_subject_code), submission_id: String(p.submission_id)
    });
    SpreadsheetApp.flush();
    return {ok: true, existing: existingRow > 0, submission_replay: false, screening_id: screeningId, review_round: reviewRound, status: 'PENDING'};
  } finally {
    lock.releaseLock();
  }
}

function listScreenings_(p) {
  const statuses = String(p.statuses || 'PENDING,HOLD').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
  const sh = getSpreadsheet_().getSheetByName(SCREENING_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const status = String(values[r][idx.status] || 'PENDING').toUpperCase();
    if (statuses.length && statuses.indexOf(status) < 0) continue;
    rows.push(screeningObject_(values[r], idx, false));
  }
  rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return {ok: true, screenings: rows, count: rows.length, stats: getStats_()};
}

function listReviewCases_(p) {
  const role = String(p.reviewer_role || '').trim();
  if (REVIEWER_ROLES.indexOf(role) < 0) return {ok: false, error: 'INVALID_REVIEWER_ROLE'};
  const ss = getSpreadsheet_();
  const sh = ss.getSheetByName(SCREENING_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const status = String(values[r][idx.status] || 'PENDING').toUpperCase();
    if (status !== 'PENDING') continue;
    const obj = screeningObject_(values[r], idx, false);
    const own = latestReview_(obj.screening_id, obj.review_round, role);
    obj.review_submitted = !!own;
    obj.review_version = own ? own.review_version : 0;
    rows.push(obj);
  }
  rows.sort((a, b) => {
    if (a.review_submitted !== b.review_submitted) return a.review_submitted ? 1 : -1;
    return String(b.updated_at).localeCompare(String(a.updated_at));
  });
  return {ok: true, cases: rows};
}

function getScreening_(p) {
  const found = findScreening_(p.screening_id);
  if (!found) return {ok: false, error: 'SCREENING_NOT_FOUND'};
  // Admin-only endpoint: expose only vascular consultation fields, not the full CRF.
  const full = getScreeningCrf_(p);
  const data = full.ok && full.payload ? (full.payload.data || {}) : {};
  const vascular = {};
  ['vessel_suspicion','vessel_site','vessel_consult_status','vessel_department',
   'vessel_consult_date','vessel_assessment','vessel_opinion'].forEach(k => {
    if (Object.prototype.hasOwnProperty.call(data, k)) vascular[k] = data[k];
  });
  return {ok: true, screening: screeningObject_(found.row, found.idx, true), stats: getStats_(), vascular_assessment: vascular};
}

function getScreeningCrf_(p) {
  const screeningId = String(p.screening_id || '').trim().toUpperCase();
  if (!/^JUOG-SCR-\d{3,4}$/.test(screeningId)) return {ok: false, error: 'INVALID_SCREENING_ID'};
  const sh = getSpreadsheet_().getSheetByName(SCREENING_CRF_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  let best = null;
  let bestVersion = -1;
  for (let r = 1; r < values.length; r++) {
    const sid = idx.screening_id !== undefined ? String(values[r][idx.screening_id] || '').toUpperCase() : '';
    if (sid !== screeningId) continue;
    const v = Number(values[r][idx.record_version] || 0);
    if (v >= bestVersion) {
      try {
        best = JSON.parse(String(values[r][idx.payload_json] || '{}'));
        bestVersion = v;
      } catch (err) {
        return {ok: false, error: 'SCREENING_CRF_JSON_ERROR'};
      }
    }
  }
  if (!best) return {ok: false, error: 'SCREENING_CRF_NOT_FOUND'};
  return {ok: true, payload: best, record_version: bestVersion};
}

function getOwnReview_(p) {
  const screeningId = String(p.screening_id || '').trim().toUpperCase();
  const role = String(p.reviewer_role || '').trim();
  const round = parseInt(p.review_round || '0', 10);
  if (REVIEWER_ROLES.indexOf(role) < 0) return {ok: false, error: 'INVALID_REVIEWER_ROLE'};
  const review = latestReview_(screeningId, round, role);
  return {ok: true, review: review || null};
}

function submitMdtReview_(p) {
  const screeningId = String(p.screening_id || '').trim().toUpperCase();
  const role = String(p.reviewer_role || '').trim();
  const reviewerName = String(p.reviewer_name || '').trim();
  const decision = String(p.decision || '').trim().toUpperCase();
  const comment = String(p.comment || '').trim();
  const round = parseInt(p.review_round || '0', 10);
  const isCorrection = !!p.is_correction;
  const correctionReason = String(p.correction_reason || '').trim();

  if (!/^JUOG-SCR-\d{3,4}$/.test(screeningId)) return {ok: false, error: 'INVALID_SCREENING_ID'};
  if (REVIEWER_ROLES.indexOf(role) < 0) return {ok: false, error: 'INVALID_REVIEWER_ROLE'};
  if (!reviewerName) return {ok: false, error: 'MISSING_REVIEWER_NAME'};
  if (['ELIGIBLE', 'INELIGIBLE', 'HOLD'].indexOf(decision) < 0) return {ok: false, error: 'INVALID_DECISION'};
  if (!round) return {ok: false, error: 'INVALID_REVIEW_ROUND'};
  if ((decision === 'INELIGIBLE' || decision === 'HOLD') && !comment) return {ok: false, error: 'MISSING_COMMENT'};

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok: false, error: 'LOCK_TIMEOUT'};
  try {
    const found = findScreening_(screeningId);
  if (!found) return {ok: false, error: 'SCREENING_NOT_FOUND'};
  const currentStatus = String(found.row[found.idx.status] || '').toUpperCase();
  const currentRound = parseInt(found.row[found.idx.review_round] || '1', 10) || 1;
  if (currentStatus !== 'PENDING') return {ok: false, error: 'SCREENING_NOT_OPEN', message: '現在この症例は判定入力受付中ではありません'};
  if (round !== currentRound) return {ok: false, error: 'STALE_REVIEW_ROUND', message: '申請内容が更新されています。画面を再読み込みしてください。'};

  const prior = latestReview_(screeningId, round, role);
  if (prior && !isCorrection) return {ok: false, error: 'REVIEW_ALREADY_SUBMITTED', message: 'この審査ラウンドではすでに判定済みです。訂正再提出を選択してください。'};
  if (isCorrection && !prior) return {ok: false, error: 'NO_PRIOR_REVIEW'};
  if (isCorrection && !correctionReason) return {ok: false, error: 'MISSING_CORRECTION_REASON'};

  const record = {
    review_id: Utilities.getUuid(), submitted_at: new Date(), screening_id: screeningId, review_round: round,
    reviewer_role: role, reviewer_name: reviewerName, review_version: prior ? Number(prior.review_version) + 1 : 1,
    is_correction: isCorrection ? 'TRUE' : 'FALSE', correction_reason: correctionReason,
    decision: decision, comment: comment,
    central_recist: '', organ_invasion: '', vessel_invasion: '', cm1_status: '',
    g3_ae_recovered: '', ecog_0_1: '', medical_safety: '',
    technically_resectable: '', surgery_appropriate: ''
  };

  if (role === 'radiology') {
    const recist = String(p.central_recist || '').trim().toUpperCase();
    const organ = String(p.organ_invasion || '').trim();
    const vessel = String(p.vessel_invasion || '').trim();
    const cm1 = String(p.cm1_status || '').trim();
    if (['CR', 'PR', 'SD', 'PD', 'NE'].indexOf(recist) < 0 || !organ || !vessel || !cm1) return {ok: false, error: 'MISSING_RADIOLOGY_FIELDS'};
    record.central_recist = recist; record.organ_invasion = organ; record.vessel_invasion = vessel; record.cm1_status = cm1;
  } else if (role === 'medical_oncology') {
    const ae = String(p.g3_ae_recovered || '').trim();
    const ecog = String(p.ecog_0_1 || '').trim();
    const safety = String(p.medical_safety || '').trim();
    if (!ae || !ecog || !safety) return {ok: false, error: 'MISSING_MEDICAL_ONCOLOGY_FIELDS'};
    record.g3_ae_recovered = ae; record.ecog_0_1 = ecog; record.medical_safety = safety;
  } else if (role === 'urology') {
    const resectable = String(p.technically_resectable || '').trim();
    const appropriate = String(p.surgery_appropriate || '').trim();
    if (!resectable || !appropriate) return {ok: false, error: 'MISSING_UROLOGY_FIELDS'};
    record.technically_resectable = resectable; record.surgery_appropriate = appropriate;
  }

  appendByHeaders_(getSpreadsheet_().getSheetByName(MDT_REVIEW_SHEET), record);
    SpreadsheetApp.flush();
    return {ok: true, review_id: record.review_id, review_version: record.review_version, screening_id: screeningId, review_round: round};
  } finally {
    lock.releaseLock();
  }
}

function getMdtReviews_(p) {
  const screeningId = String(p.screening_id || '').trim().toUpperCase();
  const found = findScreening_(screeningId);
  if (!found) return {ok: false, error: 'SCREENING_NOT_FOUND'};
  const round = parseInt(found.row[found.idx.review_round] || '1', 10) || 1;
  const reviews = {};
  REVIEWER_ROLES.forEach(role => { reviews[role] = latestReview_(screeningId, round, role); });
  const completed = REVIEWER_ROLES.filter(role => !!reviews[role]).length;
  return {ok: true, screening_id: screeningId, review_round: round, completed: completed, required: REVIEWER_ROLES.length, all_complete: completed === REVIEWER_ROLES.length, reviews: reviews};
}

function finalizeMdt_(p) {
  const screeningId = String(p.screening_id || '').trim().toUpperCase();
  const decision = String(p.decision || '').trim().toUpperCase();
  const mdtDate = String(p.mdt_date || '').trim();
  const reason = String(p.reason || '').trim();
  const consensusNote = String(p.consensus_note || '').trim();
  const adminUser = String(p.admin_user || '').trim();
  const consensusConfirmed = !!p.consensus_confirmed;

  if (!/^JUOG-SCR-\d{3,4}$/.test(screeningId)) return {ok: false, error: 'INVALID_SCREENING_ID'};
  if (['ELIGIBLE', 'INELIGIBLE', 'HOLD'].indexOf(decision) < 0) return {ok: false, error: 'INVALID_DECISION'};
  if (!mdtDate || !adminUser || !consensusConfirmed) return {ok: false, error: 'MISSING_FINAL_CONFIRMATION'};
  if ((decision === 'INELIGIBLE' || decision === 'HOLD') && !reason) return {ok: false, error: 'MISSING_REASON'};

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok: false, error: 'LOCK_TIMEOUT'};
  try {
    const found = findScreening_(screeningId);
    if (!found) return {ok: false, error: 'SCREENING_NOT_FOUND'};
    const currentStatus = String(found.row[found.idx.status] || 'PENDING').toUpperCase();
    if (currentStatus === 'REGISTERED') return {ok: true, existing: true, status: 'REGISTERED', registration_id: String(found.row[found.idx.registration_id] || ''), registration_date: isoDate_(found.row[found.idx.registered_at])};
    if (currentStatus === 'INELIGIBLE') return {ok: false, error: 'SCREENING_CLOSED'};
    if (currentStatus !== 'PENDING') return {ok: false, error: 'SCREENING_NOT_READY'};

    const round = parseInt(found.row[found.idx.review_round] || '1', 10) || 1;
    const reviews = {};
    REVIEWER_ROLES.forEach(role => { reviews[role] = latestReview_(screeningId, round, role); });
    if (REVIEWER_ROLES.some(role => !reviews[role])) return {ok: false, error: 'REVIEWS_INCOMPLETE', message: '3名の中央MDT判定が揃っていません'};

    const individualDecisions = REVIEWER_ROLES.map(role => String(reviews[role].decision || ''));
    const unanimous = individualDecisions.every(x => x === individualDecisions[0]);
    if ((!unanimous || individualDecisions[0] !== decision) && !consensusNote) {
      return {ok: false, error: 'CONSENSUS_NOTE_REQUIRED', message: '個別判定と最終合意が一致しない場合は、合意形成内容を記録してください'};
    }

    const centralRecist = String(reviews.radiology.central_recist || '').toUpperCase();
    const siteRecist = String(found.row[found.idx.site_recist] || '').toUpperCase();
    const recistConcordance = recistConcordance_(siteRecist, centralRecist);
    if (decision === 'ELIGIBLE' && ['CR', 'PR', 'SD'].indexOf(centralRecist) < 0) {
      return {ok: false, error: 'RECIST_NOT_ELIGIBLE', message: '正式登録には放射線診断医の中央RECISTがCR/PR/SDである必要があります'};
    }

    // v2.2.6: chronology hard stops for ELIGIBLE formal registration.
    // The study workflow requires central MDT approval and formal registration
    // before surgery. HOLD / INELIGIBLE decisions are not blocked by these checks.
    if (decision === 'ELIGIBLE') {
      const plannedSurgeryDate = dateOnly_(found.row[found.idx.planned_surgery_date]);
      const mdtDateOnly = dateOnly_(mdtDate);
      const registrationDate = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');

      if (plannedSurgeryDate && mdtDateOnly && plannedSurgeryDate < mdtDateOnly) {
        return {
          ok: false,
          error: 'SURGERY_BEFORE_MDT',
          message: `手術予定日（${plannedSurgeryDate}）が中央MDT最終判定日（${mdtDateOnly}）より前です。日付を確認してください。`
        };
      }

      if (plannedSurgeryDate && plannedSurgeryDate < registrationDate) {
        return {
          ok: false,
          error: 'SURGERY_BEFORE_REGISTRATION',
          message: `手術予定日（${plannedSurgeryDate}）が正式登録日（${registrationDate}）より前です。正式登録は手術前に完了する必要があります。`
        };
      }
    }

    const ss = getSpreadsheet_();
    const screenSh = ss.getSheetByName(SCREENING_SHEET);
    const auditSh = ss.getSheetByName(SCREENING_AUDIT_SHEET);
    const now = new Date();

    if (decision === 'HOLD' || decision === 'INELIGIBLE') {
      const newStatus = decision === 'HOLD' ? 'HOLD' : 'INELIGIBLE';
      setByHeader_(screenSh, found.sheetRow, found.idx, {
        updated_at: now, status: newStatus, mdt_date: mdtDate, central_recist: centralRecist, recist_concordance: recistConcordance,
        mdt_decision: decision, mdt_reason: reason, consensus_note: consensusNote, admin_user: adminUser
      });
      appendByHeaders_(auditSh, {
        timestamp: now, screening_id: screeningId, review_round: round, action: 'MDT_' + decision, status_after: newStatus,
        facility_code: String(found.row[found.idx.facility_code]), local_subject_code: String(found.row[found.idx.local_subject_code]),
        submission_id: String(found.row[found.idx.submission_id]), mdt_date: mdtDate, site_recist: siteRecist, central_recist: centralRecist, recist_concordance: recistConcordance,
        mdt_decision: decision, mdt_reason: reason, consensus_note: consensusNote, admin_user: adminUser
      });
      SpreadsheetApp.flush();
      return {ok: true, screening_id: screeningId, status: newStatus, decision: decision, site_recist: siteRecist, central_recist: centralRecist, recist_concordance: recistConcordance};
    }

    const regSh = ss.getSheetByName(REGISTRY_SHEET);
    const regValues = regSh.getDataRange().getValues();
    const rIdx = headerIndex_(regValues[0]);

    for (let r = 1; r < regValues.length; r++) {
      const regRow = regValues[r];
      if (String(regRow[rIdx.facility_code]) === String(found.row[found.idx.facility_code]) &&
          String(regRow[rIdx.local_subject_code]) === String(found.row[found.idx.local_subject_code]) &&
          String(regRow[rIdx.status] || 'ACTIVE') !== 'VOID') {
        const existingId = String(regRow[rIdx.registration_id]);
        setByHeader_(screenSh, found.sheetRow, found.idx, {updated_at: now, status: 'REGISTERED', mdt_date: mdtDate, central_recist: centralRecist, recist_concordance: recistConcordance, mdt_decision: 'ELIGIBLE', mdt_reason: '', consensus_note: consensusNote, registration_id: existingId, registered_at: regRow[rIdx.registered_at], admin_user: adminUser});
        return {ok: true, existing: true, screening_id: screeningId, status: 'REGISTERED', registration_id: existingId, registration_date: isoDate_(regRow[rIdx.registered_at])};
      }
    }

    const activeRows = regValues.slice(1).filter(row => String(row[rIdx.status] || 'ACTIVE') !== 'VOID');
    const cn1Count = countCn1OnlyRegistered_(activeRows, rIdx, found.values, found.idx);
    const sdCount = activeRows.filter(row => String(row[rIdx.best_effect]).toUpperCase() === 'SD').length;
    const settings = getSettings_();
    const totalMax = parseInt(settings.TOTAL_MAX || '42', 10);
    const allowTotalAfterMax = String(settings.ALLOW_TOTAL_AFTER_MAX || 'FALSE').toUpperCase() === 'TRUE';
    const cn1Max = parseInt(settings.CN1_MAX || '20', 10);
    const sdThreshold = parseInt(settings.SD_HOLD_THRESHOLD || '12', 10);
    const allowSdAfter = String(settings.ALLOW_SD_AFTER_THRESHOLD || 'FALSE').toUpperCase() === 'TRUE';
    const bestEffect = String(found.row[found.idx.best_effect] || '').toUpperCase();

    if (activeRows.length >= totalMax && !allowTotalAfterMax) return {ok: false, error: 'TOTAL_CAP_REACHED', message: `目標登録数 ${totalMax} 例に到達しています`};
    if (isCn1Only_(found.row[found.idx.cT], found.row[found.idx.cN], found.row[found.idx.cM]) && cn1Count >= cn1Max) return {ok: false, error: 'CN1_CAP_REACHED', message: `cN1登録上限 ${cn1Max} 例に到達しています`};
    if (bestEffect === 'SD' && sdCount >= sdThreshold && !allowSdAfter) return {ok: false, error: 'SD_CAP_HOLD', message: `SD症例が ${sdThreshold} 例に到達しているため、新規SD登録は一時保留です`};

    let maxNo = 0;
    regValues.slice(1).forEach(row => { const m = String(row[rIdx.registration_id] || '').match(/^JUOG-(\d+)$/); if (m) maxNo = Math.max(maxNo, parseInt(m[1], 10)); });
    const registrationId = 'JUOG-' + String(maxNo + 1).padStart(3, '0');

    appendByHeaders_(regSh, {
      registered_at: now, registration_id: registrationId, status: 'ACTIVE',
      facility_code: String(found.row[found.idx.facility_code]), facility_name: String(found.row[found.idx.facility_name]),
      local_subject_code: String(found.row[found.idx.local_subject_code]), reporter_email: String(found.row[found.idx.reporter_email]),
      consent_date: String(found.row[found.idx.consent_date]), mdt_date: mdtDate, cN: String(found.row[found.idx.cN]),
      best_effect: bestEffect, site_recist: siteRecist, screening_id: screeningId, central_recist: centralRecist, recist_concordance: recistConcordance
    });
    setByHeader_(screenSh, found.sheetRow, found.idx, {
      updated_at: now, status: 'REGISTERED', mdt_date: mdtDate, central_recist: centralRecist, recist_concordance: recistConcordance,
      mdt_decision: 'ELIGIBLE', mdt_reason: '', consensus_note: consensusNote,
      registration_id: registrationId, registered_at: now, admin_user: adminUser
    });
    appendByHeaders_(auditSh, {
      timestamp: now, screening_id: screeningId, review_round: round, action: 'MDT_ELIGIBLE_REGISTER', status_after: 'REGISTERED',
      facility_code: String(found.row[found.idx.facility_code]), local_subject_code: String(found.row[found.idx.local_subject_code]),
      submission_id: String(found.row[found.idx.submission_id]), mdt_date: mdtDate, site_recist: siteRecist, central_recist: centralRecist, recist_concordance: recistConcordance,
      mdt_decision: 'ELIGIBLE', mdt_reason: '', consensus_note: consensusNote, registration_id: registrationId, admin_user: adminUser
    });
    SpreadsheetApp.flush();
    return {ok: true, existing: false, screening_id: screeningId, status: 'REGISTERED', registration_id: registrationId, registration_date: Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd'), site_recist: siteRecist, central_recist: centralRecist, recist_concordance: recistConcordance, counts_after: {total: activeRows.length + 1, cN1: cn1Count + (isCn1Only_(found.row[found.idx.cT], found.row[found.idx.cN], found.row[found.idx.cM]) ? 1 : 0), SD: sdCount + (bestEffect === 'SD' ? 1 : 0)}};
  } finally {
    lock.releaseLock();
  }
}

function numOrNull_(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dateOnly_(v) {
  const s = isoDate_(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function validateScreeningHardStops_(p) {
  const data = (p.crf_payload && p.crf_payload.data) || {};
  const errors = [];
  // Legacy snapshots and frozen UUID retries remain valid; new snapshots require consultation.
  const schema = String((p.crf_payload || {}).schema_version || '');
  if (schema === '2026-12-08-v2.2.2-vascular' || Object.prototype.hasOwnProperty.call(data, 'vessel_suspicion')) {
    const suspicion = data.vessel_suspicion;
    if (['なし','あり'].indexOf(suspicion) < 0) errors.push('画像上の血管浸潤の疑いを選択してください');
    const fields = ['vessel_site','vessel_consult_status','vessel_department','vessel_consult_date','vessel_assessment','vessel_opinion'];
    if (suspicion === 'あり') {
      fields.forEach(k => { if (typeof data[k] !== 'string' || !data[k].trim()) errors.push('血管浸潤コンサルト情報不足: '+k); });
      if (data.vessel_consult_status !== '実施済') errors.push('専門診療科へのコンサルトが必要です');
      if (['安全に切除可能','血管合併切除・再建等を条件に安全に切除可能'].indexOf(data.vessel_assessment) < 0) errors.push('安全に切除可能であることの確認が必要です');
      const d = String(data.vessel_consult_date || '');
      const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d+'T00:00:00Z') : null;
      if (!dt || isNaN(dt.getTime()) || dt.toISOString().slice(0,10) !== d || d > Utilities.formatDate(new Date(),TIMEZONE,'yyyy-MM-dd')) errors.push('コンサルト実施日が不正です');
      if (data.unresectable_vessel !== 'なし') errors.push('既存の大血管浸潤除外基準を再確認してください');
    } else if (suspicion === 'なし' && fields.some(k => String(data[k] || '').trim())) {
      errors.push('血管浸潤の疑いなしの場合、コンサルト情報は空欄にしてください');
    }
  }
  const h = numOrNull_(data.height_cm), w = numOrNull_(data.weight_kg);
  if (h !== null && (h < 80 || h > 250)) errors.push('身長は80〜250 cmの範囲で入力してください（桁・単位を確認してください）');
  if (w !== null && (w < 20 || w >= 300)) errors.push('体重は20〜300 kg未満の範囲で入力してください（桁・単位を確認してください）');
  const vit = data.screening_vitals || {};
  const sbp = numOrNull_(vit.sbp), dbp = numOrNull_(vit.dbp), pulse = numOrNull_(vit.pulse), temp = numOrNull_(vit.temperature);
  if (sbp !== null && (sbp < 40 || sbp > 300)) errors.push('収縮期血圧の桁を確認してください');
  if (dbp !== null && (dbp < 20 || dbp > 200)) errors.push('拡張期血圧の桁を確認してください');
  if (pulse !== null && (pulse < 20 || pulse > 250)) errors.push('脈拍の桁を確認してください');
  if (temp !== null && (temp < 25 || temp > 45)) errors.push('体温の桁・単位を確認してください');
  if (sbp !== null && dbp !== null && dbp >= sbp) errors.push('拡張期血圧が収縮期血圧以上です');

  const consent = dateOnly_(p.consent_date || data.consent_date);
  const planned = dateOnly_(p.planned_surgery_date || data.planned_surgery_date);
  const evpEnd = dateOnly_(data.evp_end);
  if (consent && planned && planned < consent) errors.push('手術予定日が同意取得日より前です');
  if (evpEnd && planned && evpEnd > planned) errors.push('EVP最終投与日が手術予定日より後です');
  if (errors.length) return {ok:false, error:'HARD_VALIDATION_FAILED', message:errors.join(' / ')};
  return {ok:true};
}

function validateVitalBlockHardStops_(v, label, errors) {
  if (!v || typeof v !== 'object') return;
  const sbp=numOrNull_(v.sbp), dbp=numOrNull_(v.dbp), pulse=numOrNull_(v.pulse), temp=numOrNull_(v.temperature);
  if (sbp !== null && (sbp < 40 || sbp > 300)) errors.push(label+'：収縮期血圧の桁を確認してください');
  if (dbp !== null && (dbp < 20 || dbp > 200)) errors.push(label+'：拡張期血圧の桁を確認してください');
  if (pulse !== null && (pulse < 20 || pulse > 250)) errors.push(label+'：脈拍の桁を確認してください');
  if (temp !== null && (temp < 25 || temp > 45)) errors.push(label+'：体温の桁・単位を確認してください');
  if (sbp !== null && dbp !== null && dbp >= sbp) errors.push(label+'：拡張期血圧が収縮期血圧以上です');
}

function validateCrfHardStops_(payload, registryInfo) {
  const data = payload.data || {};
  const errors = [];
  const regDate = dateOnly_(registryInfo.registration_date);
  const consentDate = dateOnly_(registryInfo.consent_date);
  const deathDate = dateOnly_(data.death_date);
  const refDate = dateOnly_(data.reference_date);
  const opDate = dateOnly_(data.operation_date);
  const evpEnd = dateOnly_(data.last_evp_date);
  const visitDate = dateOnly_(data.visit_date || data.day30_visit_date);

  if (deathDate && regDate && deathDate < regDate) errors.push('死亡日が研究登録日より前です');
  if (refDate && regDate && refDate < regDate) errors.push('手術日/予定日が研究登録日より前です');
  if (opDate && regDate && opDate < regDate) errors.push('手術実施日が研究登録日より前です');
  if (opDate && consentDate && opDate < consentDate) errors.push('手術実施日が同意取得日より前です');
  if (evpEnd && opDate && evpEnd > opDate) errors.push('EVP最終投与日が手術実施日より後です');
  if (visitDate && refDate && visitDate < refDate) errors.push('評価日が手術日/予定日より前です');

  validateVitalBlockHardStops_(data.day0_vitals, 'Day0バイタル', errors);
  validateVitalBlockHardStops_(data.inpatient_vitals, '入院中バイタル', errors);
  if (errors.length) return {ok:false, error:'HARD_VALIDATION_FAILED', message:errors.join(' / ')};
  return {ok:true};
}


function getLatestCrfPayload_(sheetName, registrationId, crfType) {
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  if (!sh) return {ok:false, error:'SOURCE_SHEET_NOT_FOUND'};

  const values = sh.getDataRange().getValues();
  if (!values || values.length < 2) return {ok:true, found:false};

  const idx = headerIndex_(values[0]);
  if (idx.registration_id === undefined || idx.payload_json === undefined) {
    return {ok:false, error:'SOURCE_SHEET_SCHEMA_ERROR'};
  }

  let best = null;
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (String(row[idx.registration_id] || '').trim().toUpperCase() !== String(registrationId || '').trim().toUpperCase()) continue;
    if (idx.crf_type !== undefined && crfType && String(row[idx.crf_type] || '') !== String(crfType)) continue;

    const version = idx.record_version !== undefined ? Number(row[idx.record_version] || 0) : 0;
    const savedAt = idx.saved_at !== undefined && row[idx.saved_at] instanceof Date ? row[idx.saved_at].getTime() : 0;

    if (!best || version > best.version || (version === best.version && savedAt > best.savedAt)) {
      let payload = null;
      try {
        payload = JSON.parse(String(row[idx.payload_json] || '{}'));
      } catch (err) {
        return {ok:false, error:'SOURCE_PAYLOAD_PARSE_ERROR'};
      }
      best = {
        version: version,
        savedAt: savedAt,
        submissionId: idx.submission_id !== undefined ? String(row[idx.submission_id] || '') : '',
        facilityCode: idx.facility_code !== undefined ? String(row[idx.facility_code] || '') : '',
        facilityName: idx.facility_name !== undefined ? String(row[idx.facility_name] || '') : '',
        payload: payload
      };
    }
  }

  if (!best) return {ok:true, found:false};
  return {
    ok:true,
    found:true,
    record_version:best.version,
    submission_id:best.submissionId,
    facility_code:best.facilityCode,
    facility_name:best.facilityName,
    payload:best.payload
  };
}


function getCrfLinkage_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const sourceType = String(p.source_crf_type || 'perioperative_30d').trim();

  const registry = validateSubject_({registration_id:id, facility_code:''});
  if (!registry.ok) return registry;

  if (sourceType !== 'perioperative_30d') {
    return {ok:false, error:'UNSUPPORTED_SOURCE_CRF_TYPE'};
  }

  const latest = getLatestCrfPayload_(CRF_30D_SHEET, id, 'perioperative_30d');
  if (!latest.ok) return latest;

  if (!latest.found) {
    return {
      ok:true,
      source_found:false,
      registration_id:id,
      facility_code:String(registry.facility_code || ''),
      facility_name:String(registry.facility_name || ''),
      message:'周術期・30日CRFがまだ保存されていません。手術情報は手入力してください。'
    };
  }

  // Hard consistency check: source CRF must belong to the same registered facility.
  if (
    String(latest.facility_code || '') &&
    String(registry.facility_code || '') &&
    String(latest.facility_code) !== String(registry.facility_code)
  ) {
    return {
      ok:false,
      error:'SOURCE_FACILITY_MISMATCH',
      message:'周術期・30日CRFの施設情報が中央登録台帳と一致しません。事務局へ確認してください。'
    };
  }

  const data = (latest.payload && latest.payload.data) || {};
  const surgeryPerformed = String(data.surgery_performed || '');
  let referenceDate = '';

  if (surgeryPerformed === '実施した') {
    referenceDate = String(data.operation_date || data.reference_date || '');
  } else if (surgeryPerformed === '実施しなかった') {
    referenceDate = String(data.reference_date || '');
  }

  if (!['実施した', '実施しなかった'].includes(surgeryPerformed) || !referenceDate) {
    return {
      ok:false,
      error:'SOURCE_SURGERY_INFO_INCOMPLETE',
      message:'周術期・30日CRFから手術実施有無または基準日を安全に取得できません。事務局へ確認してください。',
      facility_code:String(registry.facility_code || ''),
      facility_name:String(registry.facility_name || '')
    };
  }

  return {
    ok:true,
    source_found:true,
    registration_id:id,
    facility_code:String(registry.facility_code || ''),
    facility_name:String(registry.facility_name || ''),
    surgery_performed:surgeryPerformed,
    reference_date:referenceDate,
    record_version:Number(latest.record_version || 0),
    submission_id:String(latest.submission_id || '')
  };
}


function validateDay90SourceLink_(payload) {
  const data = payload.data || {};
  if (String(payload.crf_type || '') !== 'day90') return {ok:true};
  if (data.source_30d_linked !== true) return {ok:true};

  const id = String(payload.registration_id || '').trim().toUpperCase();
  const latest = getLatestCrfPayload_(CRF_30D_SHEET, id, 'perioperative_30d');
  if (!latest.ok) return latest;
  if (!latest.found) {
    return {ok:false, error:'SOURCE_CRF_MISSING', message:'参照元の周術期・30日CRFが見つかりません。'};
  }

  const expectedVersion = Number(data.source_30d_record_version || 0);
  const expectedSubmissionId = String(data.source_30d_submission_id || '');

  if (
    Number(latest.record_version || 0) !== expectedVersion ||
    String(latest.submission_id || '') !== expectedSubmissionId
  ) {
    return {
      ok:false,
      error:'SOURCE_CRF_UPDATED',
      message:'参照元の周術期・30日CRFが更新されています。90日CRFで「既存情報を取得」をやり直してください。'
    };
  }
  return {ok:true};
}


function draftKey_(registrationId, crfType, visit) {
  return [
    String(registrationId || '').trim().toUpperCase(),
    String(crfType || '').trim(),
    String(visit || '').trim()
  ].join('|');
}

function draftCodePepper_() {
  const props = PropertiesService.getScriptProperties();
  let pepper = props.getProperty('DRAFT_CODE_PEPPER');
  if (!pepper) {
    pepper = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('DRAFT_CODE_PEPPER', pepper);
  }
  return pepper;
}

function draftCodeHash_(code) {
  const value = String(code || '').trim();
  if (!/^\d{6}$/.test(value)) return '';
  const signature = Utilities.computeHmacSha256Signature(value, draftCodePepper_());
  return Utilities.base64EncodeWebSafe(signature).replace(/=+$/g, '');
}

function generateDraftResumeCode_() {
  const seed = Utilities.getUuid() + '|' + String(new Date().getTime()) + '|' + String(Math.random());
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  let n = 0;
  for (let i = 0; i < 4; i++) n = n * 256 + (digest[i] & 0xff);
  return ('000000' + String(n % 1000000)).slice(-6);
}

function normalizeDraftEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

function validDraftEmail_(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeDraftEmail_(value));
}

function screeningDraftId_(facilityCode, localSubjectCode) {
  const raw = String(facilityCode || '').trim().toUpperCase() + '|' + String(localSubjectCode || '').trim();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  const hex = digest.map(function(b) { const v = (b < 0 ? b + 256 : b); return ('0' + v.toString(16)).slice(-2); }).join('');
  return 'PREMDT-' + hex.slice(0, 24).toUpperCase();
}

function saveScreeningDraft_(p) {
  const facilityCode = String(p.facility_code || '').trim();
  const facilityName = String(p.facility_name || '').trim();
  const localCode = String(p.local_subject_code || '').trim();
  const ownerEmail = normalizeDraftEmail_(p.reporter_email);
  const draftState = p.draft_state;
  if (!facilityCode || !facilityName || !localCode) return {ok:false, error:'MISSING_SCREENING_DRAFT_KEY'};
  if (!validDraftEmail_(ownerEmail)) return {ok:false, error:'INVALID_DRAFT_EMAIL'};
  if (!draftState || typeof draftState !== 'object' || Array.isArray(draftState)) return {ok:false, error:'MISSING_DRAFT_STATE'};
  if (containsDirectIdentifier_(draftState)) return {ok:false, error:'DIRECT_IDENTIFIER_NOT_ALLOWED'};

  const syntheticId = screeningDraftId_(facilityCode, localCode);
  const key = draftKey_(syntheticId, 'screening', 'mdt_application');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    const idx = headerIndex_(values[0]);
    let existingRow = -1;
    let existingOwner = '';
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][idx.draft_key] || '') === key) {
        existingRow = r + 1;
        existingOwner = normalizeDraftEmail_(values[r][idx.reporter_email]);
        break;
      }
    }
    if (existingRow > 0 && existingOwner && ownerEmail !== existingOwner) return {ok:false, error:'DRAFT_EMAIL_MISMATCH'};
    const now = new Date();
    const rowObj = {
      draft_key:key, updated_at:now, registration_id:syntheticId, crf_type:'screening', visit:'mdt_application',
      facility_code:facilityCode, facility_name:facilityName, reporter_email:ownerEmail,
      schema_version:String(p.schema_version || ''), draft_json:JSON.stringify(draftState)
    };
    if (existingRow > 0) setByHeader_(sh, existingRow, idx, rowObj);
    else appendByHeaders_(sh, rowObj);
    SpreadsheetApp.flush();
    return {ok:true, existing:existingRow > 0, updated_at:Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"), facility_code:facilityCode, facility_name:facilityName, reporter_email:ownerEmail};
  } finally { lock.releaseLock(); }
}

function getScreeningDraft_(p) {
  const facilityCode = String(p.facility_code || '').trim();
  const localCode = String(p.local_subject_code || '').trim();
  const suppliedEmail = normalizeDraftEmail_(p.reporter_email);
  if (!facilityCode || !localCode) return {ok:false, error:'MISSING_SCREENING_DRAFT_KEY'};
  if (!validDraftEmail_(suppliedEmail)) return {ok:false, error:'INVALID_DRAFT_EMAIL'};
  const syntheticId = screeningDraftId_(facilityCode, localCode);
  const key = draftKey_(syntheticId, 'screening', 'mdt_application');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, source_found:false};
    const idx = headerIndex_(values[0]);
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') !== key) continue;
      const storedEmail = normalizeDraftEmail_(values[r][idx.reporter_email]);
      if (suppliedEmail !== storedEmail) return {ok:false, error:'DRAFT_EMAIL_MISMATCH'};
      let draftState = {};
      try { draftState = JSON.parse(String(values[r][idx.draft_json] || '{}')); }
      catch (err) { return {ok:false, error:'DRAFT_PARSE_ERROR'}; }
      return {ok:true, source_found:true, updated_at:isoDateTime_(values[r][idx.updated_at]), facility_code:String(values[r][idx.facility_code] || facilityCode), facility_name:String(values[r][idx.facility_name] || ''), reporter_email:storedEmail, schema_version:String(values[r][idx.schema_version] || ''), draft_state:stripDirectIdentifiers_(draftState)};
    }
    return {ok:true, source_found:false};
  } finally { lock.releaseLock(); }
}

function deleteScreeningDraft_(p) {
  const facilityCode = String(p.facility_code || '').trim();
  const localCode = String(p.local_subject_code || '').trim();
  if (!facilityCode || !localCode) return {ok:false, error:'MISSING_SCREENING_DRAFT_KEY'};
  const syntheticId = screeningDraftId_(facilityCode, localCode);
  const key = draftKey_(syntheticId, 'screening', 'mdt_application');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, deleted:false};
    const idx = headerIndex_(values[0]);
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') === key) { sh.deleteRow(r + 1); return {ok:true, deleted:true}; }
    }
    return {ok:true, deleted:false};
  } finally { lock.releaseLock(); }
}

function saveDraft_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const crfType = String(p.crf_type || '').trim();
  const visit = String(p.visit || '').trim();
  const draftState = p.draft_state;
  const ownerEmail = normalizeDraftEmail_(p.reporter_email);
  if (!id || !crfType || !visit) return {ok:false, error:'MISSING_DRAFT_KEY'};
  if (!draftState || typeof draftState !== 'object' || Array.isArray(draftState)) {
    return {ok:false, error:'MISSING_DRAFT_STATE'};
  }
  if (containsDirectIdentifier_(draftState)) return {ok:false, error:'DIRECT_IDENTIFIER_NOT_ALLOWED'};
  if (!validDraftEmail_(ownerEmail)) return {ok:false, error:'INVALID_DRAFT_EMAIL'};

  const registry = validateSubject_({registration_id:id, facility_code:String(p.facility_code || '').trim()});
  if (!registry.ok) return registry;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    const idx = headerIndex_(values[0]);
    const key = draftKey_(id, crfType, visit);
    const now = new Date();

    let existingRow = -1;
    let existingOwner = '';
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][idx.draft_key] || '') === key) {
        existingRow = r + 1;
        existingOwner = normalizeDraftEmail_(values[r][idx.reporter_email]);
        break;
      }
    }

    // A saved draft belongs to the e-mail used when it was first saved.
    // It cannot be overwritten with another address from the facility screen.
    if (existingRow > 0 && existingOwner && ownerEmail !== existingOwner) {
      return {ok:false, error:'DRAFT_EMAIL_MISMATCH'};
    }

    const rowObj = {
      draft_key:key,
      updated_at:now,
      registration_id:id,
      crf_type:crfType,
      visit:visit,
      facility_code:String(registry.facility_code || p.facility_code || ''),
      facility_name:String(registry.facility_name || p.facility_name || ''),
      reporter_email:ownerEmail,
      schema_version:String(p.schema_version || ''),
      draft_json:JSON.stringify(draftState)
    };

    if (existingRow > 0) setByHeader_(sh, existingRow, idx, rowObj);
    else appendByHeaders_(sh, rowObj);
    SpreadsheetApp.flush();
    return {
      ok:true,
      existing:existingRow > 0,
      updated_at:Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      registration_id:id,
      facility_code:String(registry.facility_code || ''),
      facility_name:String(registry.facility_name || ''),
      reporter_email:ownerEmail
    };
  } finally {
    lock.releaseLock();
  }
}

function getDraft_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const crfType = String(p.crf_type || '').trim();
  const visit = String(p.visit || '').trim();
  const suppliedEmail = normalizeDraftEmail_(p.reporter_email);
  if (!id || !crfType || !visit) return {ok:false, error:'MISSING_DRAFT_KEY'};
  if (!validDraftEmail_(suppliedEmail)) return {ok:false, error:'INVALID_DRAFT_EMAIL'};

  const registry = validateSubject_({registration_id:id, facility_code:''});
  if (!registry.ok) return registry;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, source_found:false, registration_id:id};
    const idx = headerIndex_(values[0]);
    const key = draftKey_(id, crfType, visit);

    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') !== key) continue;
      const storedEmail = normalizeDraftEmail_(values[r][idx.reporter_email]);
      if (!storedEmail) return {ok:false, error:'DRAFT_EMAIL_NOT_SET'};
      if (suppliedEmail !== storedEmail) return {ok:false, error:'DRAFT_EMAIL_MISMATCH'};

      let draftState = {};
      try {
        draftState = JSON.parse(String(values[r][idx.draft_json] || '{}'));
      } catch (err) {
        return {ok:false, error:'DRAFT_PARSE_ERROR'};
      }
      return {
        ok:true,
        source_found:true,
        registration_id:id,
        crf_type:crfType,
        visit:visit,
        updated_at:isoDateTime_(values[r][idx.updated_at]),
        facility_code:String(registry.facility_code || values[r][idx.facility_code] || ''),
        facility_name:String(registry.facility_name || values[r][idx.facility_name] || ''),
        reporter_email:storedEmail,
        schema_version:String(values[r][idx.schema_version] || ''),
        draft_state:stripDirectIdentifiers_(draftState)
      };
    }
    return {ok:true, source_found:false, registration_id:id};
  } finally {
    lock.releaseLock();
  }
}

function resetDraftCode_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const crfType = String(p.crf_type || '').trim();
  const visit = String(p.visit || '').trim();
  const adminUser = String(p.admin_user || '').trim();
  if (!id || !crfType || !visit) return {ok:false, error:'MISSING_DRAFT_KEY'};
  if (!adminUser) return {ok:false, error:'MISSING_ADMIN_USER'};

  const registry = validateSubject_({registration_id:id, facility_code:''});
  if (!registry.ok) return registry;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, source_found:false, registration_id:id};
    const idx = headerIndex_(values[0]);
    const key = draftKey_(id, crfType, visit);

    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') !== key) continue;
      const row = r + 1;
      const newCode = generateDraftResumeCode_();
      const newHash = draftCodeHash_(newCode);
      if (!newHash) return {ok:false, error:'DRAFT_CODE_GENERATION_FAILED'};
      const now = new Date();
      setByHeader_(sh, row, idx, {
        resume_code_hash:newHash,
        failed_attempts:0,
        locked_until:'',
        code_reset_at:now,
        code_reset_by:adminUser
      });
      SpreadsheetApp.flush();
      return {
        ok:true,
        source_found:true,
        registration_id:id,
        crf_type:crfType,
        visit:visit,
        resume_code:newCode,
        reporter_email:String(values[r][idx.reporter_email] || ''),
        facility_code:String(registry.facility_code || values[r][idx.facility_code] || ''),
        facility_name:String(registry.facility_name || values[r][idx.facility_name] || ''),
        updated_at:isoDateTime_(values[r][idx.updated_at]),
        code_reset_at:Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
        code_reset_by:adminUser
      };
    }
    return {ok:true, source_found:false, registration_id:id};
  } finally {
    lock.releaseLock();
  }
}


function updateDraftEmail_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const crfType = String(p.crf_type || '').trim();
  const visit = String(p.visit || '').trim();
  const newEmail = normalizeDraftEmail_(p.new_reporter_email);
  const adminUser = String(p.admin_user || '').trim();
  if (!id || !crfType || !visit) return {ok:false, error:'MISSING_DRAFT_KEY'};
  if (!validDraftEmail_(newEmail)) return {ok:false, error:'INVALID_DRAFT_EMAIL'};
  if (!adminUser) return {ok:false, error:'MISSING_ADMIN_USER'};

  const registry = validateSubject_({registration_id:id, facility_code:''});
  if (!registry.ok) return registry;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, source_found:false, registration_id:id};
    const idx = headerIndex_(values[0]);
    const key = draftKey_(id, crfType, visit);
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') !== key) continue;
      const row = r + 1;
      const oldEmail = normalizeDraftEmail_(values[r][idx.reporter_email]);
      const now = new Date();
      setByHeader_(sh, row, idx, {
        reporter_email:newEmail,
        email_reset_at:now,
        email_reset_by:adminUser
      });
      SpreadsheetApp.flush();
      return {
        ok:true,
        source_found:true,
        registration_id:id,
        old_reporter_email:oldEmail,
        reporter_email:newEmail,
        email_reset_at:Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
        email_reset_by:adminUser
      };
    }
    return {ok:true, source_found:false, registration_id:id};
  } finally {
    lock.releaseLock();
  }
}

function deleteDraft_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const crfType = String(p.crf_type || '').trim();
  const visit = String(p.visit || '').trim();
  if (!id || !crfType || !visit) return {ok:false, error:'MISSING_DRAFT_KEY'};

  const registry = validateSubject_({registration_id:id, facility_code:''});
  if (!registry.ok) return registry;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok:false, error:'LOCK_TIMEOUT'};
  try {
    const ss = getSpreadsheet_();
    const sh = ensureSheetHeaders_(ss, CRF_DRAFT_SHEET, CRF_DRAFT_HEADERS);
    const values = sh.getDataRange().getValues();
    if (values.length < 2) return {ok:true, deleted:false};
    const idx = headerIndex_(values[0]);
    const key = draftKey_(id, crfType, visit);
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][idx.draft_key] || '') === key) {
        sh.deleteRow(r + 1);
        SpreadsheetApp.flush();
        return {ok:true, deleted:true};
      }
    }
    return {ok:true, deleted:false};
  } finally {
    lock.releaseLock();
  }
}

function saveCrf_(p) {
  const payload = p.payload;
  if (!payload || typeof payload !== 'object') return {ok: false, error: 'MISSING_PAYLOAD'};
  if (containsDirectIdentifier_(payload)) return {ok:false, error:'DIRECT_IDENTIFIER_NOT_ALLOWED'};
  const crfType = String(payload.crf_type || '');
  const sheetName = crfSheetForType_(crfType);
  if (!sheetName) return {ok: false, error: 'UNSUPPORTED_CRF_TYPE'};

  const validation = validateSubject_({registration_id: payload.registration_id, facility_code: payload.facility_code});
  if (!validation.ok) return validation;

  // Linked-source version must be checked under the same write lock.
  // Identical submission retries are handled without changing prior history.
  const hardCheck = validateCrfHardStops_(payload, validation);
  if (!hardCheck.ok) return hardCheck;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return {ok: false, error: 'LOCK_TIMEOUT'};
  try {
    return savePayloadToSheet_(sheetName, payload, true);
  } finally {
    lock.releaseLock();
  }
}

function savePayloadToSheet_(sheetName, payload, enforceVersionRules) {
  // The existing caller holds the GAS ScriptLock. Keep one submission_id for
  // one logical CRF version, and do not report success until both CRF and audit
  // have been verified. Sheets does not support atomic cross-sheet transactions.
  if (enforceVersionRules) {
    const expectedKey = [String(payload.registration_id || ''), String(payload.crf_type || ''), String(payload.visit || '')].join('|');
    if (String(payload.record_key || '') !== expectedKey) return {ok:false, error:'RECORD_KEY_MISMATCH'};
  }
  const ss = getSpreadsheet_();
  const sh = ss.getSheetByName(sheetName);
  if (!sh) return {ok:false, error:'CRF_SHEET_NOT_FOUND'};
  const submissionId = String(payload.submission_id || '').trim();
  const recordKey = String(payload.record_key || '').trim();
  const kind = String(payload.submission_kind || (sheetName === SCREENING_CRF_SHEET ? '初回報告' : '')).trim();
  if (!submissionId || !recordKey) return {ok: false, error: 'MISSING_SUBMISSION_METADATA'};

  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0] || []);
  const required = ['submission_id', 'record_key', 'record_version', 'payload_json',
    'registration_id', 'facility_code'];
  if (enforceVersionRules && required.some(k => idx[k] === undefined)) {
    return {ok:false, error:'CRF_SCHEMA_INCOMPLETE'};
  }
  const matches = values.slice(1).filter(row =>
    String(row[idx.submission_id] || '') === submissionId);
  if (matches.length > 1) return {ok:false, error:'CRF_DUPLICATE_SUBMISSION_ID'};

  if (matches.length === 1) {
    const row = matches[0];
    if (enforceVersionRules) {
      if (String(row[idx.record_key] || '') !== recordKey ||
          String(row[idx.registration_id] || '') !== String(payload.registration_id || '') ||
          String(row[idx.facility_code] || '') !== String(payload.facility_code || '') ||
          String(row[idx.payload_json] || '') !== JSON.stringify(payload)) {
        return {ok:false, error:'SUBMISSION_ID_CONFLICT'};
      }
      // This is the critical recovery path. After a prior audit write failure,
      // same-UUID retry must complete or verify the audit without adding CRF v3.
      const previousVersion = Number(row[idx.record_version]);
      if (!Number.isSafeInteger(previousVersion) || previousVersion < 1) {
        return {ok:false, error:'CRF_VERSION_INVALID'};
      }
      const audited = ensureCrfAuditRow_(ss, sheetName, payload, previousVersion);
      if (!audited.ok) return audited;
    }
    return {ok:true, existing:true, record_version:Number(row[idx.record_version] || 1), submission_id:submissionId};
  }

  const priorRows = values.slice(1).filter(row =>
    String(row[idx.record_key] || '') === recordKey);
  const priorCount = priorRows.length;
  if (enforceVersionRules) {
    if (kind === '初回報告' && priorCount > 0)
      return {ok:false, error:'INITIAL_ALREADY_EXISTS', message:'この時点の初回報告はすでに保存されています。訂正報告を選択してください。'};
    if (kind === '訂正報告' && priorCount === 0)
      return {ok:false, error:'NO_PRIOR_RECORD_FOR_CORRECTION', message:'訂正対象となる既存報告がありません。'};
    if (kind === '訂正報告' && !String(payload.correction_reason || '').trim())
      return {ok:false, error:'MISSING_CORRECTION_REASON'};

    if (kind === '訂正報告') {
      // Browser/session loss can lose the original UUID. Compare against the
      // latest fully audited CRF without exposing clinical data or writing a
      // new version. This cannot recover a DIFFERENT pending request.
      const versions = priorRows.map(row => Number(row[idx.record_version]));
      if (versions.some(v => !Number.isSafeInteger(v) || v < 1) ||
          new Set(versions).size !== versions.length ||
          Math.max(...versions) !== priorCount) {
        return {ok:false, error:'PREVIOUS_CRF_HISTORY_INCONSISTENT'};
      }
      const lastVersion = priorCount;
      const lastRow = priorRows.find(row => Number(row[idx.record_version]) === lastVersion);
      let previous;
      try {
        previous = JSON.parse(String(lastRow[idx.payload_json] || ''));
      } catch (_err) {
        return {ok:false, error:'PREVIOUS_CRF_PAYLOAD_UNREADABLE'};
      }
      if (!previous || typeof previous !== 'object' || Array.isArray(previous) ||
          String(previous.submission_id || '') !== String(lastRow[idx.submission_id] || '') ||
          String(previous.record_key || '') !== recordKey ||
          String(previous.registration_id || '') !== String(payload.registration_id || '') ||
          String(previous.facility_code || '') !== String(payload.facility_code || '')) {
        return {ok:false, error:'PREVIOUS_CRF_PAYLOAD_MISMATCH'};
      }
      // Inspect only: a different request must NOT silently repair/alter a
      // preceding unconfirmed submission. Same-UUID retry can repair it.
      const previousAudit = ensureCrfAuditRow_(ss, sheetName, previous,
        lastVersion, {repairMissing:false});
      if (!previousAudit.ok) {
        return {ok:false, error:'PREVIOUS_CRF_AUDIT_UNCONFIRMED'};
      }
      if (semanticallySameCrf_(previous, payload)) {
        return {ok:false, error:'DUPLICATE_CONTENT_ALREADY_RECORDED',
          record_version:lastVersion, existing:true};
      }
    }
    // Prevent time-of-check/time-of-use races between 30d edits and 90d/FUP
    // saves. The ScriptLock is held and the source is checked for new writes.
    const sourceCheck = validateDay90SourceLink_(payload);
    if (!sourceCheck.ok) return sourceCheck;
  }

  const version = priorCount + 1;
  const flat = flattenObject_(payload);
  const rowObj = {
    saved_at:new Date(), record_version:version,
    submission_id:submissionId, record_key:recordKey, submission_kind:kind,
    correction_reason:String(payload.correction_reason || ''), submitted_at:String(payload.submitted_at || ''),
    registration_id:String(payload.registration_id || ''), facility_code:String(payload.facility_code || ''),
    facility_name:String(payload.facility_name || ''), reporter_email:String(payload.reporter_email || ''),
    crf_type:String(payload.crf_type || ''), visit:String(payload.visit || ''),
    schema_version:String(payload.schema_version || ''), study_code:String(payload.study_code || ''),
    payload_json:JSON.stringify(payload)
  };
  Object.keys(flat).forEach(k => {
    if (!Object.prototype.hasOwnProperty.call(rowObj, k)) rowObj[k] = flat[k];
  });
  ensureDynamicHeaders_(sh, Object.keys(rowObj));
  appendByHeaders_(sh, rowObj);
  if (enforceVersionRules) {
    // Return an error (never success) when sheet readback is missing or altered.
    const verified = verifySavedCrfRow_(sh, payload, version);
    if (!verified.ok) return verified;
    const audited = ensureCrfAuditRow_(ss, sheetName, payload, version);
    if (!audited.ok) return audited;
  }
  SpreadsheetApp.flush();
  return {ok:true, existing:false, record_version:version, submission_id:submissionId};
}

/** Compare clinical/metadata content while excluding only ephemeral request ID
 * and submitted_at timestamp. Do not compare just a hash/partial field subset. */
function semanticallySameCrf_(a, b) {
  const canonical = value => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach(k => {
        if (value[k] !== undefined) out[k] = canonical(value[k]);
      });
      return out;
    }
    return value;
  };
  const removeTransport = value => {
    const obj = Object.assign({}, value || {});
    delete obj.submission_id;
    delete obj.submitted_at;
    return canonical(obj);
  };
  return JSON.stringify(removeTransport(a)) === JSON.stringify(removeTransport(b));
}

/** Check the CRF persisted exactly once before acknowledging or auditing it. */
function verifySavedCrfRow_(sh, payload, version) {
  try {
    SpreadsheetApp.flush();
    const rows = sh.getDataRange().getValues();
    const idx = headerIndex_(rows[0] || []);
    const needed = ['submission_id', 'record_key', 'record_version', 'payload_json',
      'registration_id', 'facility_code'];
    if (needed.some(k => idx[k] === undefined)) return {ok:false, error:'CRF_READBACK_SCHEMA_INCOMPLETE'};
    const matches = rows.slice(1).filter(row =>
      String(row[idx.submission_id] || '') === String(payload.submission_id || ''));
    if (matches.length !== 1) return {ok:false, error:'CRF_READBACK_COUNT_MISMATCH', retryable:true};
    const row = matches[0];
    if (String(row[idx.record_key] || '') !== String(payload.record_key || '') ||
        Number(row[idx.record_version]) !== Number(version) ||
        String(row[idx.payload_json] || '') !== JSON.stringify(payload) ||
        String(row[idx.registration_id] || '') !== String(payload.registration_id || '') ||
        String(row[idx.facility_code] || '') !== String(payload.facility_code || '')) {
      return {ok:false, error:'CRF_READBACK_CONTENT_MISMATCH'};
    }
    return {ok:true};
  } catch (_err) {
    // Do not leak patient data or internal spreadsheet exception text to client.
    return {ok:false, error:'CRF_READBACK_UNCONFIRMED', retryable:true};
  }
}

/** Validate and repair a missing audit row on same-UUID retry under ScriptLock.
 * If a matching audit row exists, never add another audit event.
 * If an audit row conflicts or the readback is missing, do not report success. */
function ensureCrfAuditRow_(ss, sheetName, payload, version, options) {
  try {
    const sh = ss.getSheetByName(CRF_AUDIT_SHEET);
    if (!sh) return {ok:false, error:'CRF_AUDIT_SHEET_NOT_FOUND'};
    const scan = () => {
      const rows = sh.getDataRange().getValues();
      const idx = headerIndex_(rows[0] || []);
      const needed = ['submission_id', 'sheet_name', 'record_key', 'record_version',
        'registration_id', 'facility_code', 'submission_kind'];
      if (needed.some(k => idx[k] === undefined))
        return {ok:false, error:'CRF_AUDIT_SCHEMA_INCOMPLETE'};
      const matches = rows.slice(1).filter(row =>
        String(row[idx.submission_id] || '') === String(payload.submission_id || ''));
      if (matches.length > 1) return {ok:false, error:'CRF_AUDIT_DUPLICATE_UUID'};
      if (matches.length === 1) {
        const row = matches[0];
        if (String(row[idx.sheet_name] || '') !== String(sheetName) ||
            String(row[idx.record_key] || '') !== String(payload.record_key || '') ||
            Number(row[idx.record_version]) !== Number(version) ||
            String(row[idx.registration_id] || '') !== String(payload.registration_id || '') ||
            String(row[idx.facility_code] || '') !== String(payload.facility_code || '') ||
            String(row[idx.submission_kind] || '') !== String(payload.submission_kind || '')) {
          return {ok:false, error:'CRF_AUDIT_UUID_CONFLICT'};
        }
        return {ok:true, existing:true};
      }
      return {ok:true, existing:false};
    };
    const first = scan();
    if (!first.ok || first.existing) return first;
    if (options && options.repairMissing === false) {
      return {ok:false, error:'CRF_AUDIT_MISSING_PREVIOUS'};
    }
    appendByHeaders_(sh, {
      saved_at:new Date(), sheet_name:sheetName, record_key:String(payload.record_key || ''),
      record_version:Number(version), submission_id:String(payload.submission_id || ''),
      submission_kind:String(payload.submission_kind || ''),
      registration_id:String(payload.registration_id || ''),
      facility_code:String(payload.facility_code || '')
    });
    SpreadsheetApp.flush();
    const checked = scan();
    if (!checked.ok) return checked;
    if (!checked.existing) return {ok:false, error:'CRF_AUDIT_READBACK_MISSING', retryable:true};
    return {ok:true, existing:false};
  } catch (_err) {
    return {ok:false, error:'CRF_AUDIT_UNCONFIRMED', retryable:true};
  }
}

function submissionExistsInSheet_(sheetName, submissionId) {
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  if (idx.submission_id === undefined) return false;
  for (let r = 1; r < values.length; r++) if (String(values[r][idx.submission_id] || '') === String(submissionId)) return true;
  return false;
}

function crfSheetForType_(crfType) {
  if (crfType === 'perioperative_30d') return CRF_30D_SHEET;
  if (crfType === 'day90') return CRF_90D_SHEET;
  if (crfType === 'followup') return CRF_FOLLOWUP_SHEET;
  return '';
}

function legacyRegister_(p) {
  const settings = getSettings_();
  if (String(settings.ALLOW_LEGACY_DIRECT_REGISTER || 'FALSE').toUpperCase() !== 'TRUE') return {ok: false, error: 'LEGACY_REGISTER_DISABLED', message: '施設側からの直接正式登録は禁止されています。'};
  return {ok: false, error: 'LEGACY_REGISTER_NOT_IMPLEMENTED'};
}

function validateSubject_(p) {
  const id = String(p.registration_id || '').trim().toUpperCase();
  const facilityCode = String(p.facility_code || '').trim();
  if (!/^JUOG-\d{3,4}$/.test(id)) return {ok: false, error: 'INVALID_ID_FORMAT'};
  const sh = getSpreadsheet_().getSheetByName(REGISTRY_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (String(row[idx.registration_id]).toUpperCase() === id) {
      if (String(row[idx.status] || 'ACTIVE') === 'VOID') return {ok: false, error: 'VOID_ID'};
      if (facilityCode && String(row[idx.facility_code]) !== facilityCode) return {ok: false, error: 'FACILITY_MISMATCH', message: 'JUOG登録番号と施設が一致しません'};
      return {ok: true, registration_id: id, facility_code: String(row[idx.facility_code]), facility_name: String(row[idx.facility_name]), registration_date: isoDate_(row[idx.registered_at]), consent_date: String(row[idx.consent_date] || '')};
    }
  }
  return {ok: false, error: 'ID_NOT_FOUND', message: '中央登録台帳に存在しないJUOG登録番号です'};
}

function getBackendInfo_() {
  const ss = getSpreadsheet_();
  const sheetName = String(ss.getName() || '');
  const environment = /(^|[^A-Z])TEST([^A-Z]|$)/i.test(sheetName) || /TEST/i.test(sheetName)
    ? 'TEST'
    : 'PRODUCTION';
  return {
    ok: true,
    backend_version: BACKEND_VERSION,
    vascular_consult_v1: true,
    environment: environment,
    spreadsheet_name: sheetName,
    server_time: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX")
  };
}

// Candidate AUTH-04 privacy guard. Adapted from the validated-isolation revision2
// fixture; formal approval must verify expected-field compatibility.
// Full DOB, names, chart numbers and addresses must not be centrally persisted.
function directIdentifierKey_(key) {
  const raw = String(key || '').normalize('NFKC');
  if (/(?:患者氏名|患者姓名|カルテ番号|診療録番号|生年月日)$/.test(raw)) return true;
  const normalized = raw.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return /(?:^|_)(?:full_patient_name|patient_name|patient_full_name|first_name|last_name|given_name|family_name|patient_surname|mrn|medical_record_number|patient_address|personal_address|patient_phone|birth_date|dob|full_dob|date_of_birth)$/.test(normalized);
}

function parsedNestedJson_(value) {
  if (typeof value !== 'string' || !/^\s*[\[{]/.test(value)) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_err) {
    return null;
  }
}

function containsLabeledIdentifierText_(value) {
  if (typeof value !== 'string') return false;
  const s = value.normalize('NFKC');
  return /(?:生年月日|患者氏名|カルテ番号|診療録番号)\s*(?:は|が|[:=])\s*\S/i.test(s) ||
    /(?:date\s+of\s+birth|\bDOB\b|\bMRN\b|patient\s+name)\s*[:=]\s*\S/i.test(s) ||
    /(?:生年月日|date\s+of\s+birth|\bDOB\b)\s*(?:は|が|[:=])?\s*[0-9]{4}\s*[-/年.]/i.test(s);
}

function containsDirectIdentifier_(value) {
  const parsed = parsedNestedJson_(value);
  if (parsed) return containsDirectIdentifier_(parsed);
  if (containsLabeledIdentifierText_(value)) return true;
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(containsDirectIdentifier_);
  return Object.keys(value).some(key =>
    directIdentifierKey_(key) || containsDirectIdentifier_(value[key]));
}

/** Remove identifiers from returned copies of older saved drafts without
 * rewriting historical rows. A controlled historical-data review is still
 * required before GCP sign-off: read-time masking is not erasure. */
function stripDirectIdentifiers_(value) {
  const parsed = parsedNestedJson_(value);
  if (parsed) return JSON.stringify(stripDirectIdentifiers_(parsed));
  if (containsLabeledIdentifierText_(value)) return '[REDACTED]';
  if (Array.isArray(value)) return value.map(stripDirectIdentifiers_);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  Object.keys(value).forEach(key => {
    if (!directIdentifierKey_(key)) out[key] = stripDirectIdentifiers_(value[key]);
  });
  return out;
}

function isCn1Only_(cT, cN, cM) {
  return ['cTa', 'cTis', 'cT1', 'cT2', 'cT3'].indexOf(String(cT || '').trim()) >= 0 &&
    String(cN || '').trim() === 'cN1' && String(cM || '').trim() === 'cM0';
}

function countCn1OnlyRegistered_(activeRows, rIdx, screenValues, sIdx) {
  const screeningById = {};
  screenValues.slice(1).forEach(row => {
    const id = String(row[sIdx.screening_id] || '').trim().toUpperCase();
    if (id) screeningById[id] = row;
  });
  return activeRows.filter(row => {
    if (String(row[rIdx.cN]) !== 'cN1') return false;
    const id = String(row[rIdx.screening_id] || '').trim().toUpperCase();
    const screening = screeningById[id];
    if (!screening || !String(screening[sIdx.cT] || '').trim() || !String(screening[sIdx.cM] || '').trim() ||
        String(screening[sIdx.cN] || '').trim() !== String(row[rIdx.cN] || '').trim()) {
      throw new Error('CN1_ONLY_COUNT_UNVERIFIABLE: ' + String(row[rIdx.registration_id] || id));
    }
    return isCn1Only_(screening[sIdx.cT], screening[sIdx.cN], screening[sIdx.cM]);
  }).length;
}

function getStats_() {
  const ss = getSpreadsheet_();
  const regSh = ss.getSheetByName(REGISTRY_SHEET);
  const regValues = regSh.getDataRange().getValues();
  const rIdx = headerIndex_(regValues[0]);
  const activeRows = regValues.slice(1).filter(row => String(row[rIdx.status] || 'ACTIVE') !== 'VOID');

  const screenSh = ss.getSheetByName(SCREENING_SHEET);
  const screenValues = screenSh.getDataRange().getValues();
  const sIdx = headerIndex_(screenValues[0]);
  const screeningCounts = {PENDING: 0, HOLD: 0, INELIGIBLE: 0, REGISTERED: 0};
  screenValues.slice(1).forEach(row => { const status = String(row[sIdx.status] || 'PENDING').toUpperCase(); if (Object.prototype.hasOwnProperty.call(screeningCounts, status)) screeningCounts[status]++; });

  return {ok: true, total: activeRows.length, cN1: countCn1OnlyRegistered_(activeRows, rIdx, screenValues, sIdx), SD: activeRows.filter(row => String(row[rIdx.best_effect]).toUpperCase() === 'SD').length, screenings: screeningCounts};
}

function findScreening_(screeningIdRaw) {
  const screeningId = String(screeningIdRaw || '').trim().toUpperCase();
  if (!/^JUOG-SCR-\d{3,4}$/.test(screeningId)) return null;
  const sh = getSpreadsheet_().getSheetByName(SCREENING_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  for (let r = 1; r < values.length; r++) if (String(values[r][idx.screening_id]).toUpperCase() === screeningId) return {sh: sh, values: values, idx: idx, row: values[r], sheetRow: r + 1};
  return null;
}

function latestReview_(screeningId, reviewRound, role) {
  const sh = getSpreadsheet_().getSheetByName(MDT_REVIEW_SHEET);
  const values = sh.getDataRange().getValues();
  const idx = headerIndex_(values[0]);
  let best = null;
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (String(row[idx.screening_id]).toUpperCase() !== String(screeningId).toUpperCase()) continue;
    if (Number(row[idx.review_round] || 0) !== Number(reviewRound)) continue;
    if (String(row[idx.reviewer_role]) !== role) continue;
    const obj = reviewObject_(row, idx);
    if (!best || Number(obj.review_version) > Number(best.review_version)) best = obj;
  }
  return best;
}

function reviewObject_(row, idx) {
  const keys = MDT_REVIEW_HEADERS;
  const out = {};
  keys.forEach(k => { out[k] = idx[k] === undefined ? '' : row[idx[k]]; });
  out.submitted_at = isoDateTime_(out.submitted_at);
  out.review_round = Number(out.review_round || 0);
  out.review_version = Number(out.review_version || 0);
  out.is_correction = String(out.is_correction).toUpperCase() === 'TRUE';
  Object.keys(out).forEach(k => { if (out[k] instanceof Date) out[k] = isoDateTime_(out[k]); });
  return out;
}

function screeningObject_(row, idx, includeContact) {
  const out = {
    screening_id: String(row[idx.screening_id] || ''), created_at: isoDateTime_(row[idx.created_at]), updated_at: isoDateTime_(row[idx.updated_at]),
    status: String(row[idx.status] || ''), review_round: parseInt(row[idx.review_round] || '1', 10) || 1,
    facility_code: String(row[idx.facility_code] || ''), facility_name: String(row[idx.facility_name] || ''), local_subject_code: String(row[idx.local_subject_code] || ''),
    consent_date: isoDate_(row[idx.consent_date]), ct: String(row[idx.cT] || ''), cn: String(row[idx.cN] || ''), cm: String(row[idx.cM] || ''),
    best_effect: String(row[idx.best_effect] || ''), site_recist: String(row[idx.site_recist] || ''), planned_surgery: String(row[idx.planned_surgery] || ''), planned_surgery_date: isoDate_(row[idx.planned_surgery_date]),
    mdt_date: isoDate_(row[idx.mdt_date]), central_recist: String(row[idx.central_recist] || ''), recist_concordance: String(row[idx.recist_concordance] || ''), mdt_decision: String(row[idx.mdt_decision] || ''), mdt_reason: String(row[idx.mdt_reason] || ''), consensus_note: String(row[idx.consensus_note] || ''),
    registration_id: String(row[idx.registration_id] || ''), registered_at: isoDateTime_(row[idx.registered_at]), admin_user: String(row[idx.admin_user] || '')
  };
  if (includeContact) out.reporter_email = String(row[idx.reporter_email] || '');
  return out;
}

function recistConcordance_(siteRecistRaw, centralRecistRaw) {
  const site = String(siteRecistRaw || '').trim().toUpperCase();
  const central = String(centralRecistRaw || '').trim().toUpperCase();
  if (!site || !central) return 'UNKNOWN';
  return site === central ? 'CONCORDANT' : 'DISCORDANT';
}

function backfillRecistFields_() {
  const ss = getSpreadsheet_();
  const screenSh = ss.getSheetByName(SCREENING_SHEET);
  const regSh = ss.getSheetByName(REGISTRY_SHEET);
  if (!screenSh || !regSh || screenSh.getLastRow() < 2 || regSh.getLastRow() < 2) return;

  const sValues = screenSh.getDataRange().getValues();
  const sIdx = headerIndex_(sValues[0]);
  const byScreening = {};
  for (let r = 1; r < sValues.length; r++) {
    const sid = String(sValues[r][sIdx.screening_id] || '').trim();
    if (!sid) continue;
    const site = String(sValues[r][sIdx.site_recist] || '').toUpperCase();
    const central = String(sValues[r][sIdx.central_recist] || '').toUpperCase();
    const conc = recistConcordance_(site, central);
    byScreening[sid] = {site_recist: site, central_recist: central, recist_concordance: conc};
    if (sIdx.recist_concordance !== undefined && String(sValues[r][sIdx.recist_concordance] || '') !== conc) {
      screenSh.getRange(r + 1, sIdx.recist_concordance + 1).setValue(conc);
    }
  }

  const rValues = regSh.getDataRange().getValues();
  const rIdx = headerIndex_(rValues[0]);
  for (let r = 1; r < rValues.length; r++) {
    const sid = String(rValues[r][rIdx.screening_id] || '').trim();
    const x = byScreening[sid];
    if (!x) continue;
    if (rIdx.site_recist !== undefined && !String(rValues[r][rIdx.site_recist] || '').trim()) regSh.getRange(r + 1, rIdx.site_recist + 1).setValue(x.site_recist);
    if (rIdx.central_recist !== undefined && !String(rValues[r][rIdx.central_recist] || '').trim()) regSh.getRange(r + 1, rIdx.central_recist + 1).setValue(x.central_recist);
    if (rIdx.recist_concordance !== undefined) regSh.getRange(r + 1, rIdx.recist_concordance + 1).setValue(x.recist_concordance);
  }
}

function flattenObject_(obj, prefix, out) {
  prefix = prefix || '';
  out = out || {};
  Object.keys(obj || {}).forEach(key => {
    const value = obj[key];
    const full = prefix ? prefix + '.' + key : key;
    if (value === null || value === undefined) out[full] = '';
    else if (Array.isArray(value)) out[full] = JSON.stringify(value);
    else if (typeof value === 'object' && !(value instanceof Date)) flattenObject_(value, full, out);
    else out[full] = value;
  });
  return out;
}

function ensureDynamicHeaders_(sh, headers) {
  const current = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
  let changed = false;
  headers.forEach(h => { if (current.indexOf(h) < 0) { current.push(h); changed = true; } });
  if (changed) sh.getRange(1, 1, 1, current.length).setValues([current]);
}

function appendByHeaders_(sh, obj) {
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.appendRow(headers.map(h => safeCell_(Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : '')));
}

function safeCell_(value) {
  if (value instanceof Date || typeof value === 'number' || typeof value === 'boolean') return value;
  const s = String(value === null || value === undefined ? '' : value);
  // Prevent formula injection from free-text fields while preserving displayed text.
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function setByHeader_(sh, rowNo, idx, obj) {
  Object.keys(obj).forEach(k => { if (idx[k] !== undefined) sh.getRange(rowNo, idx[k] + 1).setValue(safeCell_(obj[k])); });
}

function ensureSheetHeaders_(ss, sheetName, headers) {
  let sh = ss.getSheetByName(sheetName);
  if (!sh) sh = ss.insertSheet(sheetName);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
  } else {
    const current = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    let changed = false;
    headers.forEach(h => { if (current.indexOf(h) < 0) { current.push(h); changed = true; } });
    if (changed) sh.getRange(1, 1, 1, current.length).setValues([current]);
  }
  sh.setFrozenRows(1);
  return sh;
}

function ensureSetting_(settings, key, defaultValue) {
  if (settings.getLastRow() < 2) { settings.appendRow([key, defaultValue]); return; }
  const rows = settings.getRange(2, 1, settings.getLastRow() - 1, 2).getValues();
  if (!rows.some(r => String(r[0]) === key)) settings.appendRow([key, defaultValue]);
}

function getSettings_() {
  const sh = getSpreadsheet_().getSheetByName(SETTINGS_SHEET);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => { out[String(r[0])] = String(r[1]); });
  return out;
}

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('SPREADSHEET_ID is not configured. Run setupRegistry().');
  return SpreadsheetApp.openById(id);
}

function nextScreeningId_(values, idx) {
  let maxNo = 0;
  values.slice(1).forEach(row => { const m = String(row[idx.screening_id] || '').match(/^JUOG-SCR-(\d+)$/); if (m) maxNo = Math.max(maxNo, parseInt(m[1], 10)); });
  return 'JUOG-SCR-' + String(maxNo + 1).padStart(3, '0');
}

function headerIndex_(headers) {
  const out = {};
  headers.forEach((h, i) => { out[String(h)] = i; });
  return out;
}

function isoDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, 'yyyy-MM-dd');
  return String(v || '').substring(0, 10);
}

function isoDateTime_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss");
  return String(v || '');
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}