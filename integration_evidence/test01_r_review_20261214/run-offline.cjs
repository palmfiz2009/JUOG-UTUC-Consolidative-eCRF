/* Exercise only the missing replay matrix with the existing GAS fixture. */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const [snapshot, evidence] = process.argv.slice(2);
if (!snapshot || !evidence) {
  throw Error('Usage: node run-offline.cjs <validated source snapshot> <evidence JSON>');
}
const fixtureFile = path.resolve(snapshot, 'integration_tests', 'test_endpoint.cjs');
const existingSource = fs.readFileSync(fixtureFile, 'utf8');
const firstTest = existingSource.indexOf("\ntest('request-local sheet handles");
if (firstTest < 0) throw Error('Unexpected endpoint fixture layout');
const suite = `
const visits = [
  ['perioperative_30d', '30d'], ['day90', '90d'],
  ...[6, 9, 12, 15, 18, 21, 24].map(month => ['followup', month + 'm']),
];
const sheets = ['CRF_30d', 'CRF_90d', 'CRF_Followup', 'CRFSubmissionAudit', 'R1_Operations'];
const evidence = [];
for (const [type, visit] of visits) {
  const f = fixture();
  let outboundCalls = 0;
  const unexpectedOutbound = () => { outboundCalls++; throw Error('UNEXPECTED_OUTBOUND'); };
  f.x.MailApp = { sendEmail: unexpectedOutbound };
  f.x.GmailApp = { sendEmail: unexpectedOutbound };
  f.x.UrlFetchApp = { fetch: unexpectedOutbound, fetchAll: unexpectedOutbound };
  let source;
  if (type !== 'perioperative_30d') {
    source = f.payload('perioperative_30d', '30d', 'fixture-source-30d');
    assert.equal(f.save(source).ok, true);
  }
  const body = f.payload(type, visit, 'fixture-formal-' + visit);
  if (source) {
    body.data.source_30d_record_version = 1;
    body.data.source_30d_submission_id = source.submission_id;
  }
  assert.equal(f.save(body).record_version, 1);
  const baseline = Object.fromEntries(sheets.map(name => [name, hash(JSON.stringify(f.tables[name].rows))]));
  const replay1 = f.envelope('save_crf', { payload: body, expected_record_version: 0, staged_save: true });
  const replay2 = f.envelope('save_crf', { payload: body, expected_record_version: 0, staged_save: true });
  assert.notEqual(replay1.identity_assertion, replay2.identity_assertion);
  for (const signed of [replay1, replay2]) {
    const result = f.x.juogPr15Entry_(signed, f.c);
    assert.equal(result.ok, true);
    assert.equal(result.existing, true);
    assert.equal(result.record_version, 1);
    assert.equal(result.audit_verified, true);
    assert.equal(result.submission_id, body.submission_id);
  }
  const altered = copy(body);
  altered.data.note = 'TEST01 synthetic changed content';
  const different = f.call('save_crf', { payload: altered, expected_record_version: 0, staged_save: true });
  assert.equal(different.error, 'SUBMISSION_ID_CONFLICT');
  const repeatedSignature = f.x.juogPr15Entry_(replay2, f.c);
  assert.equal(repeatedSignature.error, 'ASSERTION_REPLAY');
  for (const name of sheets) assert.equal(hash(JSON.stringify(f.tables[name].rows)), baseline[name]);
  assert.equal(outboundCalls, 0);
  evidence.push({visit, identicalReplays: 2, unchangedVersion: 1, alteredError: different.error,
    repeatedSignatureError: repeatedSignature.error, unchangedSheets: sheets, outboundCalls});
}
fs.writeFileSync(process.argv[3], JSON.stringify({
  scope: 'OFFLINE_IN_MEMORY_REAL_GAS_SOURCE',
  consecutiveRequestsAreBrowserDoubleClick: false,
  independentQaDecision: false,
  formalPassDelta: 0,
  visits: evidence,
}, null, 2) + '\\n');
console.log('Additional offline replay matrix: ' + evidence.length + '/9 visits passed');
`;
const runner = new Module(fixtureFile, module);
runner.filename = fixtureFile;
runner.paths = Module._nodeModulePaths(path.dirname(fixtureFile));
runner._compile(existingSource.slice(0, firstTest) + suite, fixtureFile);
