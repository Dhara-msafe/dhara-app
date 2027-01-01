/**
 * Missing person: the rules, the two letters and the translations.
 * Run: node --experimental-strip-types --test src/missing/__tests__/missing.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Node wants the file ending in an import; the app's own code leaves it out.
registerHooks({
  resolve(spec, context, next) {
    return next(spec.startsWith('.') && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, context);
  },
});
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const here = (p: string) => import(new URL(p, import.meta.url).href);
const model = await here('../model.ts');
const { complaintHtml, spLetterHtml, letterFileName } = await here('../letter.ts');
const { WORDS, sayer } = await here('../words.ts');

const en = sayer('en', 'Ravi');
const basic = { missing_name: 'Ravi Kumar', age: '15', relationship: 'Son', last_seen_date: '23/12/2026', last_seen_place: 'Station Road' };
const letter = (answers: object, extra: object = {}) => complaintHtml({ answers, lang: 'en', say: en, now: new Date(2026, 11, 24), ...extra });

test('who, when and where are enough, and each gap is named', () => {
  assert.deepEqual(model.missingBasics(basic, false), []);
  assert.equal(model.firstOpenStep(basic, false), null);
  assert.deepEqual(model.missingBasics({}, false), ['missing_name', 'age', 'relationship', 'last_seen_date', 'last_seen_place']);
  assert.equal(model.firstOpenStep({ ...basic, last_seen_place: '' }, false), 'where');
  assert.equal(model.firstOpenStep({ ...basic, last_seen_place: '' }, true), null, 'a map pin is a place too');
  assert.deepEqual(model.missingBasics({ ...basic, relationship: 'Other' }, false), ['relationship']);
  assert.deepEqual(model.missingBasics({ ...basic, age: '150' }, false), ['age']);
});

test('a child is under 18, whatever way the age is typed', () => {
  for (const age of ['15', 'about 17', '6 months', '१५', '0']) assert.equal(model.isChild({ age }), true, age);
  for (const age of ['18', '45 years', '७०']) assert.equal(model.isChild({ age }), false, age);
  assert.equal(model.isChild({ age: 'not known', is_minor: 'YES' }), true, 'older drafts asked it separately');
});

test('choices: one, several, and "None" standing alone', () => {
  assert.equal(model.toggleChoice('Thin', 'Heavy'), 'Heavy');
  assert.equal(model.toggleChoice('Thin', 'Thin'), '');
  assert.equal(model.toggleChoice('Money', 'ID card', true), 'Money, ID card');
  assert.equal(model.toggleChoice('Money, ID card', 'Not known', true), 'Not known');
  assert.equal(model.toggleChoice('None', 'Pregnant', true), 'Pregnant');
  for (const o of model.CHOICES) if (!model.PAPERS.includes(o)) assert.ok(!o.includes(','), `${o}: a comma would split it`);
});

test('dates: real days only, and days missing', () => {
  assert.equal(model.parseDate('31/02/2026'), null);
  assert.equal(model.parseDate('last Monday'), null);
  assert.equal(model.daysMissing(basic, new Date(2026, 11, 24, 23, 0)), 1);
  assert.equal(model.daysMissing(basic, new Date(2027, 0, 2, 1, 0)), 10);
  const dec = model.monthGrid(2026, 11);
  assert.deepEqual(dec[0], [null, 1, 2, 3, 4, 5, 6]);
  assert.equal(dec.flat().filter(Boolean).length, 31);
});

test('a draft from the older version still opens and prints', () => {
  const a = model.migrateAnswers({ ...basic, relationship: 'nephew', last_seen_date: 'Monday evening', physical_description: 'Tall, blue shirt', last_known_contact: 'His teacher', mobile_or_vehicle: '—' });
  assert.equal(a.relationship, 'Other');
  const html = letter(a);
  for (const s of ['nephew', 'Monday evening', 'Tall, blue shirt', 'His teacher']) assert.ok(html.includes(s), s);
  assert.ok(!html.includes('Mobile phone or vehicle'));
});

test('the letter says only what was answered', () => {
  const html = letter({ ...basic, age: '40' });
  for (const s of ['child under 18', 'medicine every day', 'hurt themselves', 'taken or threatened', '<strong>Attached', 'Health needs', 'undefined', 'null'])
    assert.ok(!html.includes(s), s);
  const full = letter({ ...basic, health: 'Needs daily medicine', illness: 'Asthma', self_harm: 'Yes', threat: 'Yes', threat_who: 'A neighbour', papers: 'My own ID card; Medical papers' }, { photos: ['data:image/jpeg;base64,AA'] });
  for (const s of ['child under 18', 'needs medicine every day', 'may hurt themselves', 'taken or threatened them.', 'Yes, A neighbour', 'Photographs: 1; My own ID card; Medical papers', 'G. Ganesh v. State of Tamil Nadu, 2026', 'Section 173(2)', '24/12/2026'])
    assert.ok(full.includes(s), s);
});

test('an answer whose question went away is not printed', () => {
  const html = letter({ ...basic, threat: 'No', threat_who: 'A neighbour', illness: 'Asthma' });
  assert.ok(!html.includes('A neighbour'));
  assert.ok(!html.includes('Asthma'));
});

test('typed words cannot break the page, and blanks can be filled by hand', () => {
  const html = letter({ ...basic, missing_name: '<img src=x onerror=alert(1)>', what_happened: 'a & b\nsecond line' });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('a &amp; b<br/>second line'));
  assert.ok(html.includes('____________'), 'no station, name or address given');
});

test('no app name on the letters or their file names', () => {
  const all = [letter(basic), spLetterHtml({ answers: basic, lang: 'en', say: en }), letterFileName('Missing_person_complaint', 'Ravi Kumar'), letterFileName('Letter_to_SP', undefined)];
  for (const s of all) assert.doesNotMatch(s, /dhara/i);
  assert.equal(all[2], 'Missing_person_complaint_Ravi_Kumar.pdf');
  assert.equal(all[3], 'Letter_to_SP.pdf');
});

test('the letter to the SP uses section 173(4) and only the visit that was told', () => {
  const html = spLetterHtml({ answers: { ...basic, police_station: 'Lake View', refused_date: '24/12/2026' }, lang: 'en', say: en });
  for (const s of ['Section 173(4)', 'Lake View', '24/12/2026', 'Ravi Kumar']) assert.ok(html.includes(s), s);
  assert.ok(!html.includes('Officer I spoke to'));
});

test('the photo is on the first page of both letters, and only when there is one', () => {
  const photos = ['data:image/jpeg;base64,AA', 'data:image/jpeg;base64,BB'];
  const sp = (extra: object) => spLetterHtml({ answers: basic, lang: 'en', say: en, ...extra });
  for (const html of [letter(basic, { photos }), sp({ photos })]) {
    assert.match(html, /<figure class="face"><img src="data:image\/jpeg;base64,AA"/);
    assert.ok(html.indexOf('class="face"') < html.indexOf('<table>'));
  }
  assert.ok(!sp({}).includes('<img') && !letter(basic).includes('<img'));
});

test('every line on the screens and letters is in Hindi and Marathi', () => {
  const files = [...readdirSync(resolve(ROOT, 'app/missing')).map((f) => `app/missing/${f}`), 'app/missing-alert.tsx',
    ...['share.ts', 'message.ts', 'poster.ts', 'posterFile.web.ts', 'ui.tsx', 'PlaceBox.tsx', 'model.ts', 'letter.ts', 'useVoiceTyping.ts'].map((f) => `src/missing/${f}`)];
  const lines = new Set<string>();
  for (const f of files) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (const m of src.matchAll(/say\((?:[^()'"]*\? )?(?:'([^']+)'|"([^"]+)")(?: : '([^']+)')?/g)) for (const s of m.slice(1)) if (s) lines.add(s);
    for (const m of src.matchAll(/(?<![\w-])'((?:\{name\}|[A-Z0-9])[^'\n]* [^'\n]*)'/g)) if (!/^(Inter|Noto)/.test(m[1])) lines.add(m[1]);
  }
  for (const step of model.STEPS) {
    lines.add(step.title); if (step.sub) lines.add(step.sub); if (step.more) { lines.add(step.more.label); lines.add(step.more.hint); }
    for (const f of model.stepFields(step)) { lines.add(f.label); if (f.hint) lines.add(f.hint); }
  }
  for (const o of model.CHOICES) lines.add(o);
  assert.ok(lines.size > 300, `found ${lines.size}`);
  const missing = [...lines].filter((l) => !WORDS[l]?.[0] || !WORDS[l]?.[1]);
  assert.deepEqual(missing, []);
  for (const [k, pair] of Object.entries(WORDS) as [string, [string, string]][])
    for (const t of pair) assert.deepEqual((t.match(/\{\w+\}/g) ?? []).sort(), (k.match(/\{\w+\}/g) ?? []).sort(), k);
});

test('the name goes into the line, and "the person" when there is none', () => {
  assert.equal(en('{name} is found'), 'Ravi is found');
  assert.equal(sayer('en', '')('{name} is found'), 'The person is found');
  assert.equal(sayer('hi', 'रवि')('Where was {name} last seen?'), 'रवि को आखिरी बार कहाँ देखा गया?');
});

test('every screen with text boxes sits in the shared page that keeps clear of the keyboard', () => {
  for (const f of ['interview', 'attachments', 'station', 'refused', 'follow-up', 'check', 'result'])
    assert.match(read(`app/missing/${f}.tsx`), /<Page testID=/, f);
});

test('the shared map does not talk about an arrival area here', () => {
  assert.match(read('src/missing/PlaceBox.tsx'), /<DestinationMapPicker[^>]*pinTitle=\{say\([^>]*hint=\{say\(/);
  for (const f of ['DestinationMapPicker.tsx', 'DestinationMapPicker.web.tsx']) assert.match(read(`src/women/${f}`), /\{hint \?\? \(hasPin/);
});

test('the web opens the feature, and calls go through the outbound guard', () => {
  assert.doesNotMatch(read('src/preview/comingSoon.ts'), /'\/missing'/);
  assert.match(read('src/missing/ui.tsx'), /openExternal\(`tel:/);
});

const poster = await here('../poster.ts');
const share = await here('../message.ts');
const adult = { ...basic, age: '45', last_seen_time: '6 PM', clothes_top: 'White shirt', height: '5 ft 6', wears: 'Glasses, Hearing aid', beard: 'None',
  reporter_mobile: '98000 00001', reporter_name: 'Asha Rao', also_called: 'Chintu', skin_tone: 'Fair', languages: 'Telugu, Hindi', vehicle: 'Red bike TS09 1234', travel_mode: 'Bus', speech_walk: 'Speaks slowly',
  mobile_number: '97000 11111', father_name: 'Mahesh', friends: 'Kiran', social: '@ravi', seen_with: 'Suresh', home_address: '12 Secret Lane', school_work: 'City College', illness: 'Asthma', health: 'Memory loss', threat_who: 'A neighbour', self_harm: 'Yes' };
const filed = { draftId: 'd', followUp: { firNumber: '12/2027' }, station: { name: 'Lake View', phone: '040 123' } };
const makeIt = (phone: boolean, photo?: string) =>
  poster.posterHtml(poster.makePoster(share.shareDetails(adult, en), poster.posterFields(adult, filed, en, 'en', phone), en, photo));

test('the poster opens only for an adult, and only with an FIR number', () => {
  assert.equal(poster.posterState(adult, filed.followUp), 'ready');
  assert.equal(poster.posterState(adult, { firNumber: ' ' }), 'no-fir');
  assert.equal(poster.posterState(adult, undefined), 'no-fir');
  assert.equal(poster.posterState({ ...adult, age: '15' }, filed.followUp), 'child');
  assert.equal(poster.posterState({ ...adult, age: '', is_minor: 'YES' }, filed.followUp), 'child');
});

test('the poster and the message never hold the address, illness, school or suspicion', () => {
  const said = [makeIt(true), share.circleMessage(share.shareDetails(adult, en), 'Asha', en).join('\n'), JSON.stringify(share.shareDetails(adult, en))];
  for (const s of said) assert.doesNotMatch(s, /Secret Lane|City College|Asthma|Memory loss|neighbour|Hearing aid|97000|Mahesh|Kiran|@ravi|Suresh|dhara|undefined|null/i);
  for (const s of ['MISSING', 'Ravi Kumar', 'Age: 45', '23/12/2026, 6 PM, Station Road', 'White shirt', 'Height: 5 ft 6, Skin tone: Fair, Glasses', 'Also called: Chintu', 'Speaks slowly', 'Telugu, Hindi', 'Red bike TS09 1234', 'Bus', 'Call Asha Rao', 'Seen this person? Call 112', 'Lake View · 040 123', 'FIR number: 12/2027'])
    assert.ok(said[0].includes(s), s);
});

test('the family number is on the poster only when it is ticked, and typed words cannot break it', () => {
  assert.ok(makeIt(true).includes('98000 00001'));
  assert.doesNotMatch(makeIt(false), /98000 00001|Asha/);
  const p = poster.makePoster({ name: '<img src=x>', age: '', last_seen: '', wearing: '', contact_phone: '' }, poster.posterFields({}, filed, en, 'en', false), en);
  assert.ok(!poster.posterHtml(p).includes('<img src=x>'));
});

test('the message says what the person will see, and who to call first', () => {
  const lines = share.circleMessage(share.shareDetails(adult, en), 'Asha', en);
  assert.deepEqual(lines, ['Asha is asking for your help.', 'Ravi Kumar is missing', 'Age: 45', 'Last seen: 23/12/2026, 6 PM, Station Road', 'Wearing: White shirt',
    'If you see Ravi, call 112 first. Then call Asha on 98000 00001.']);
  assert.equal(share.circleMessage(share.shareDetails({ ...adult, reporter_mobile: '' }, en), 'Asha', en).at(-1), 'If you see Ravi, call 112 first.');
});
