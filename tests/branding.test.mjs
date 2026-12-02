import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

// Pure checks: node --test tests/branding.test.mjs
// Optional isolated DOM/mobile checks (no account, server writes or network):
// MOSTRADOR_BROWSER_TESTS=1 node --test tests/branding.test.mjs
const source = readFileSync(new URL('../src/branding.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const baseSettings = () => ({
  name: 'Lino & Luz', primaryColor: '#3D5B50', accentColor: '#F3EDE4', logo: '',
  whatsapp: '525525110745', email: 'hola@linoyluz.example', website: 'https://example.com/',
  hours: '  Lunes a viernes: 10 a 19\r\nSábado: sólo con cita.  ',
  socials: {
    instagram: 'https://www.instagram.com/',
    facebook: 'https://www.facebook.com/profile.php?id=12345',
    tiktok: 'https://www.tiktok.com/',
    youtube: 'https://www.youtube.com/channel/UCEXAMPLE'
  }
});

function loadBranding() {
  const listeners = new Map();
  const context = {
    window: {}, URL, Event,
    document: { addEventListener(name, callback, capture) {
      const values = listeners.get(name) || [];
      values.push({callback, capture}); listeners.set(name, values);
    } }
  };
  vm.runInNewContext(source, context, {filename: 'branding.js'});
  return {branding: context.window.MostradorBranding, listeners};
}

function formFixture(current = baseSettings(), mode = 'legacy') {
  const nodes = {
    businessName: {value: current.name}, primaryColor: {value: current.primaryColor},
    accentColor: {value: current.accentColor}, weeklyHoursMode: {value: mode},
    // Quoted HTML attributes can normalize line endings. The original setting
    // must remain authoritative until the user explicitly migrates the hours.
    legacyHours: {value: 'normalized DOM value'}, hoursNote: {value: ''}
  };
  for (const [platform, original] of Object.entries(current.socials || {})) {
    nodes[platform] = {value: '', dataset: {socialOriginal: original, socialInitial: ''}, focus() {}};
  }
  for (let day = 0; day < 7; day++) {
    nodes['hoursOpen' + day] = {checked: false, focus() {}};
    nodes['hoursStart' + day] = {value: '', disabled: true};
    nodes['hoursEnd' + day] = {value: '', disabled: true};
  }
  return {nodes, elements: {namedItem(name) { return nodes[name] || null; }}};
}

function openDay(form, day, start, end) {
  form.nodes['hoursOpen' + day].checked = true;
  form.nodes['hoursStart' + day].value = start;
  form.nodes['hoursEnd' + day].value = end;
}

test('an unrelated name edit preserves legacy hours exactly and keeps legacy profile links', () => {
  const {branding} = loadBranding(), current = baseSettings(), form = formFixture(current);
  form.nodes.businessName.value = '  Nuevo nombre  ';
  const draft = branding.captureDraft(form, current);
  assert.equal(draft.name, '  Nuevo nombre  ');
  assert.equal(draft.hours, current.hours);
  assert.deepEqual(plain(draft.socials), current.socials);
  const result = branding.collect(form, current);
  assert.equal(result.error, undefined);
  assert.equal(result.settings.name, 'Nuevo nombre');
  assert.equal(result.settings.hours, current.hours);
  assert.equal(result.settings.weeklyHours, null);
  assert.deepEqual(plain(result.settings.socials), current.socials);
});

test('legacy forms missing all calendar controls retain their hours', () => {
  const {branding} = loadBranding(), current = baseSettings(), form = formFixture(current);
  delete form.nodes.weeklyHoursMode;
  assert.equal(branding.collect(form, current).settings.hours, current.hours);
});

test('an explicit remove clears both calendar and readable hours', () => {
  const {branding} = loadBranding(), form = formFixture(baseSettings(), 'absent');
  const result = branding.collect(form, baseSettings());
  assert.equal(result.settings.hours, '');
  assert.equal(result.settings.weeklyHours, null);
});

test('the weekly calendar has seven distinct Sunday-indexed days and readable overnight hours', () => {
  const {branding} = loadBranding(), form = formFixture(baseSettings(), 'calendar');
  openDay(form, 1, '09:00', '18:00');
  openDay(form, 2, '22:00', '06:00');
  form.nodes.hoursNote.value = '  Atención con cita  ';
  const result = branding.collect(form, baseSettings());
  assert.equal(result.error, undefined);
  const model = plain(result.settings.weeklyHours);
  assert.equal(model.version, 1);
  assert.equal(model.days.length, 7);
  assert.deepEqual(model.days.map(day => day.day).sort(), [0,1,2,3,4,5,6]);
  assert.deepEqual(model.days.find(day => day.day === 0), {day: 0, open: false, start: '', end: ''});
  assert.equal(model.note, 'Atención con cita');
  assert.match(result.settings.hours, /Lun: 09:00–18:00/);
  assert.match(result.settings.hours, /Mar: 22:00–06:00 \(\+1 día\)/);
  assert.match(result.settings.hours, /Dom: cerrado/);
  assert.ok(result.settings.hours.length <= 400);
});

for (const [start, end, field] of [
  ['', '18:00', 'hoursStart1'], ['09:00', '', 'hoursStart1'],
  ['24:00', '18:00', 'hoursStart1'], ['09:00', '18:60', 'hoursStart1'],
  ['9:00', '18:00', 'hoursStart1'], ['09:00', '09:00', 'hoursEnd1']
]) test(`rejects invalid open interval ${JSON.stringify(start)} to ${JSON.stringify(end)}`, () => {
  const {branding} = loadBranding(), form = formFixture(baseSettings(), 'calendar');
  openDay(form, 1, start, end);
  assert.equal(branding.collect(form, baseSettings()).field, field);
});

test('calendar validation requires every day control and clears closed-day time leftovers', () => {
  const {branding} = loadBranding(), form = formFixture(baseSettings(), 'calendar');
  form.nodes.hoursStart0.value = '09:00'; form.nodes.hoursEnd0.value = '18:00';
  const result = branding.collect(form, baseSettings());
  assert.deepEqual(plain(result.settings.weeklyHours.days.find(day => day.day === 0)), {day:0,open:false,start:'',end:''});
  delete form.nodes.hoursOpen6;
  assert.equal(branding.collect(form, baseSettings()).field, 'weeklyHoursMode');
});

test('a 120-character note with seven overnight days fits the readable-hours budget', () => {
  const {branding} = loadBranding(), form = formFixture(baseSettings(), 'calendar');
  for (let day = 0; day < 7; day++) openDay(form, day, '20:00', '02:00');
  form.nodes.hoursNote.value = 'N'.repeat(120);
  const result = branding.collect(form, baseSettings());
  assert.equal(result.error, undefined);
  assert.ok(result.settings.hours.length <= 400);
  form.nodes.hoursNote.value += 'X';
  assert.equal(branding.collect(form, baseSettings()).field, 'hoursNote');
});

for (const [field, maximum] of [
  ['headerNote',80],['heroEyebrow',80],['aboutTitle',80],['contactTitle',80],['socialTitle',80],['footerNote',160],
  ['tagline',100],['businessDescription',300],['catalogTitle',100]
]) test(`${field} accepts its boundary and rejects one extra character`, () => {
  const {branding} = loadBranding(), form = formFixture();
  form.nodes[field] = {value: 'A'.repeat(maximum)};
  assert.equal(branding.collect(form, baseSettings()).error, undefined);
  form.nodes[field].value += 'B';
  assert.equal(branding.collect(form, baseSettings()).field, field);
});

for (const [platform, raw, expected] of [
  ['instagram','@lino_luz','https://www.instagram.com/lino_luz'],
  ['facebook','lino.luz','https://www.facebook.com/lino.luz'],
  ['tiktok','@lino_luz','https://www.tiktok.com/@lino_luz'],
  ['youtube','LinoLuz','https://www.youtube.com/@LinoLuz'],
  ['youtube','https://www.youtube.com/channel/UCOTHER?view=1','https://www.youtube.com/channel/UCOTHER?view=1'],
  ['facebook','https://www.facebook.com/profile.php?id=98765','https://www.facebook.com/profile.php?id=98765'],
  ['instagram','www.instagram.com/linoluz/','https://www.instagram.com/linoluz/']
]) test(`normalizes ${platform} input ${raw}`, () => {
  const {branding} = loadBranding(), current = baseSettings(), form = formFixture(current);
  form.nodes[platform].value = raw; form.nodes[platform].dataset.socialTouched = 'true';
  const result = branding.collect(form, current);
  assert.equal(result.error, undefined);
  assert.equal(result.settings.socials[platform], expected);
});

test('a homepage stays intact until explicitly removed, and a changed ordinary handle can be cleared', () => {
  const {branding} = loadBranding(), current = baseSettings(), form = formFixture(current);
  assert.equal(branding.collect(form, current).settings.socials.instagram, current.socials.instagram);
  form.nodes.instagram.dataset.socialTouched = 'true';
  assert.equal(branding.collect(form, current).settings.socials.instagram, '');
  form.nodes.facebook = {value:'',dataset:{socialOriginal:'https://www.facebook.com/linoluz/',socialInitial:'linoluz'}};
  assert.equal(branding.collect(form, current).settings.socials.facebook, '');
});

for (const raw of ['javascript:alert(1)', 'https://instagram.com.evil.test/me', 'http://www.instagram.com/me', 'https://name:secret@instagram.com/me', 'a user']) {
  test(`rejects unsafe or malformed social input ${raw}`, () => {
    const {branding} = loadBranding(), current = baseSettings(), form = formFixture(current);
    form.nodes.instagram.value = raw; form.nodes.instagram.dataset.socialTouched = 'true';
    assert.equal(branding.collect(form, current).field, 'instagram');
  });
}

test('rendered calendar preserves incomplete drafts and preview escapes editable text', () => {
  const {branding} = loadBranding();
  const model = {version:1,days:Array.from({length:7},(_,day)=>({day,open:day===1,start:'',end:''})),note:''};
  const html = branding.render({...baseSettings(),weeklyHours:model});
  assert.match(html, /name="weeklyHoursMode" value="calendar"/);
  assert.equal((html.match(/data-hours-toggle="[0-6]"/g) || []).length, 7);
  const preview = branding.renderPreview({...baseSettings(),headerNote:'<script>bad</script>',about:'Historia',aboutTitle:'Así empezamos',socialTitle:'Nos encontramos aquí',footerNote:'Un detalle cada día.'});
  assert.ok(!preview.includes('<script>'));
  for (const text of ['&lt;script&gt;', 'Así empezamos', 'Nos encontramos aquí', 'Un detalle cada día.']) assert.ok(preview.includes(text));
});

test('calendar actions emit one update, copy Monday only to weekdays and honor inert', () => {
  const {listeners} = loadBranding(), form = formFixture();
  let emitted = 0;
  const panels = {calendar:{hidden:true},legacy:{hidden:false},empty:{hidden:true}}, status={textContent:''};
  form.inert = false; form.closest = () => null;
  form.querySelector = selector => selector === '[data-hours-status]' ? status : panels[selector.replace('[data-hours-', '').replace(']', '')];
  form.nodes.weeklyHoursMode.dispatchEvent = () => emitted++;
  const click = action => {
    const button={disabled:false,dataset:{brandingAction:action},closest(selector){return selector==='[data-branding-action]'?this:selector==='#settings-form'?form:null;}};
    for(const {callback} of listeners.get('click')) callback({target:button,preventDefault(){}});
  };
  click('configure-hours');
  assert.equal(form.nodes.weeklyHoursMode.value, 'calendar'); assert.equal(panels.calendar.hidden, false);
  openDay(form,1,'22:00','02:00'); click('copy-weekdays');
  for(const day of [2,3,4,5]) {assert.equal(form.nodes['hoursOpen'+day].checked,true);assert.equal(form.nodes['hoursStart'+day].value,'22:00');assert.equal(form.nodes['hoursEnd'+day].value,'02:00');}
  assert.equal(form.nodes.hoursOpen0.checked,false);assert.equal(form.nodes.hoursOpen6.checked,false);assert.equal(emitted,2);
  form.inert=true;form.nodes.hoursStart1.value='10:00';click('copy-weekdays');
  assert.equal(form.nodes.hoursStart2.value,'22:00');assert.equal(emitted,2);
});

test('optional isolated browser: mobile form layout and native calendar/social controls', {
  skip: process.env.MOSTRADOR_BROWSER_TESTS !== '1', timeout: 60000
}, async () => {
  const require=createRequire(import.meta.url);
  const defaultModule='C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright';
  const {chromium}=require(process.env.MOSTRADOR_PLAYWRIGHT_MODULE || defaultModule);
  const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
  try {
    const context=await browser.newContext();
    await context.route('**/*',route=>route.abort());
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const css=['styles.css','branding.css'].map(name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')).join('\n');
    await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><main class="workspace"><div id="app"></div></main></body></html>');
    await page.addScriptTag({content:source});
    await page.evaluate(settings=>{
      window.__brandingCurrent=settings;
      document.querySelector('#app').innerHTML=window.MostradorBranding.render(settings);
      document.addEventListener('input',event=>{if(event.target.closest('#settings-form'))window.__brandingDraft=window.MostradorBranding.captureDraft(document.querySelector('#settings-form'),window.__brandingCurrent);});
    },baseSettings());
    await page.locator('[data-hours-legacy] [data-branding-action="configure-hours"]').click();
    await page.locator('#business-hours-open-1').check();
    await page.locator('#business-hours-start-1').fill('22:00');
    await page.locator('#business-hours-end-1').fill('02:00');
    await page.getByRole('button',{name:'Copiar lunes a martes–viernes',exact:true}).click();
    const collected=await page.evaluate(()=>window.MostradorBranding.collect(document.querySelector('#settings-form'),window.__brandingCurrent));
    assert.equal(collected.error,undefined);assert.equal(collected.settings.weeklyHours.days.find(day=>day.day===2).start,'22:00');
    await page.locator('#business-instagram').fill('lino_luz');
    assert.equal(await page.evaluate(()=>window.__brandingDraft.socials.instagram),'https://www.instagram.com/lino_luz');
    for(const width of [320,390,760,1024]) {
      await page.setViewportSize({width,height:950});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow at '+width);
      const inputs=await page.locator('.branding-day-times input:not(:disabled)').all();
      for(const input of inputs) {const box=await input.boundingBox();assert.ok(box && box.x>=0 && box.x+box.width<=width+1,'time input stays within viewport at '+width);}
    }
    await page.locator('#settings-form').evaluate(form=>{form.inert=true;});
    await page.locator('[data-branding-action="remove-hours"]').last().evaluate(button=>button.click());
    assert.equal(await page.locator('[name="weeklyHoursMode"]').inputValue(),'calendar');
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
