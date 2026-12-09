import test from 'node:test';
import assert from 'node:assert/strict';
import { dueReason, previewProblem, sha, slotRule } from '../lib/schedule.js';

test('slotRule: weekly rule at the window start, grace = window length, midnight crossing', () => {
  assert.deepEqual(slotRule({ days: ['Saturday'], utc: '14:00-16:00' }), { rrule: 'FREQ=WEEKLY;BYDAY=SA;BYHOUR=14;BYMINUTE=0', grace: 120 });
  assert.deepEqual(slotRule({ days: ['Tuesday', 'Wednesday'], utc: '23:30-01:00' }), { rrule: 'FREQ=WEEKLY;BYDAY=TU,WE;BYHOUR=23;BYMINUTE=30', grace: 90 });
  assert.equal(slotRule({ days: ['Funday'], utc: '14:00-16:00' }), null);
  assert.equal(slotRule({ days: ['Monday'], utc: 'soon' }), null);
});

test('dueReason: posts only the approved, unchanged text, never twice', () => {
  const text = 'Title\nBody';
  const row = { in: true, status: 'draft', approved: { sha: sha(text) } };
  assert.equal(dueReason(row, text), '');
  assert.match(dueReason(row, text + '!'), /changed after approval/);
  assert.match(dueReason({ ...row, approved: undefined }, text), /not approved/);
  assert.match(dueReason({ ...row, status: 'posted' }, text), /already posted/);
  assert.match(dueReason(row, null), /no post file/);
  assert.match(dueReason({ ...row, in: false }, text), /not in the plan/);
  const sch = { ...row, schedule: { prompt: sha('P') } };
  assert.equal(dueReason(sch, text, 'P'), '');
  assert.match(dueReason(sch, text, 'P edited'), /PROMPT\.md changed/);
  assert.match(dueReason(sch, text, null), /PROMPT\.md changed/);
});

test('previewProblem: exactly the one image the card shows, or none', () => {
  assert.equal(previewProblem([]), '');
  assert.equal(previewProblem(['preview.png']), '');
  assert.equal(previewProblem(['preview.mp4']), '');
  assert.match(previewProblem(['preview.mov']), /not png/);
  assert.match(previewProblem(['preview.png', 'preview.webp']), /more than one/);
  assert.match(previewProblem(['preview.PNG']), /not png/);
  assert.match(previewProblem(['preview.svg']), /not png/);
});
