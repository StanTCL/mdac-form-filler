'use strict';

const MDAC_URL = 'https://imigresen-online.imi.gov.my/mdac/register';
const FORMAT = 'mdac-form-filler';
const STORE_KEY = 'mdacData';
const LISTS_KEY = 'mdacLists';

const STATES = ['JOHOR', 'KEDAH', 'KELANTAN', 'MELAKA', 'NEGERI SEMBILAN', 'PAHANG', 'PULAU PINANG', 'PERAK',
  'PERLIS', 'SELANGOR', 'TERENGGANU', 'SABAH', 'SARAWAK', 'WP KUALA LUMPUR', 'WP LABUAN', 'WP PUTRAJAYA'];

// Used until the extension has read the full list from the MDAC page once.
const FALLBACK_COUNTRIES = [['SGP', 'SINGAPORE'], ['MYS', 'MALAYSIA'], ['CHN', 'CHINA'], ['IND', 'INDIA'],
  ['IDN', 'INDONESIA'], ['PHL', 'PHILIPPINES'], ['THA', 'THAILAND'], ['VNM', 'VIETNAM'], ['MMR', 'MYANMAR'],
  ['KOR', 'REPUBLIC OF KOREA'], ['JPN', 'JAPAN'], ['HKG', 'HONG KONG SAR'], ['TWN', 'TAIWAN'],
  ['AUS', 'AUSTRALIA'], ['NZL', 'NEW ZEALAND'], ['GBR', 'UNITED KINGDOM'], ['USA', 'UNITED STATES']];

const TRIP_FIELDS = [
  { k: 'arrivalDate', label: 'Arrival date', type: 'date', req: true },
  { k: 'departureDate', label: 'Departure date', type: 'date', req: true },
  { k: 'travelMode', label: 'Mode of travel', type: 'select', opts: ['AIR', 'LAND', 'SEA'], req: true },
  { k: 'flightNo', label: 'Flight / vessel / vehicle no.', type: 'text', max: 30, req: true, upper: true },
  { k: 'embark', label: 'Last port of embarkation (country)', type: 'country', req: true, wide: true },
  { k: 'accommodationType', label: 'Accommodation', type: 'select', wide: true, req: true,
    opts: ['HOTEL/MOTEL/REST HOUSE', 'RESIDENCE OF FRIENDS/RELATIVES', 'OTHERS'] },
  { k: 'address1', label: 'Address line 1', type: 'text', max: 100, req: true, wide: true },
  { k: 'address2', label: 'Address line 2', type: 'text', max: 100, wide: true },
  { k: 'state', label: 'State', type: 'select', opts: STATES, req: true },
  { k: 'city', label: 'City', type: 'city', req: true, ph: 'e.g. JOHOR BAHRU' },
  { k: 'postcode', label: 'Postcode', type: 'text', max: 5, req: true, digits: true },
];

const TRAVELLER_FIELDS = [
  { k: 'name', label: 'Full name (as in passport)', type: 'text', max: 60, req: true, wide: true, upper: true },
  { k: 'passportNo', label: 'Passport number', type: 'text', max: 12, req: true, upper: true },
  { k: 'sex', label: 'Sex', type: 'select', opts: ['MALE', 'FEMALE'], req: true },
  { k: 'nationality', label: 'Nationality', type: 'country', req: true },
  { k: 'placeOfBirth', label: 'Place of birth (country)', type: 'country', req: true },
  { k: 'dob', label: 'Date of birth', type: 'date', req: true },
  { k: 'passportExpiry', label: 'Passport expiry', type: 'date', req: true },
  { k: 'email', label: 'Email (also fills Confirm Email)', type: 'email', max: 100, req: true, wide: true },
  { k: 'mobileCode', label: 'Phone country code', type: 'text', max: 4, ph: 'Auto, e.g. 65', digits: true },
  { k: 'mobile', label: 'Mobile number', type: 'text', max: 12, req: true, digits: true },
];

let data = emptyData();
let lists = { countries: null, cities: {} };
let openCards = new Set();
let fillState = {}; // traveller id -> { result, filledAt }
let pendingImport = null;
let undoSnapshot = null;
let saveTimer = null;

const $ = (id) => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10);

function emptyTrip() {
  const t = {};
  TRIP_FIELDS.forEach((f) => { t[f.k] = ''; });
  return t;
}
function emptyTraveller() {
  const t = { id: uid(), submitted: false };
  TRAVELLER_FIELDS.forEach((f) => { t[f.k] = ''; });
  return t;
}
function emptyData() { return { trip: emptyTrip(), travellers: [] }; }
// The panel always shows at least one traveller, so the traveller fields are never missing.
function ensureTraveller() {
  if (!data.travellers.length) {
    const t = emptyTraveller();
    data.travellers.push(t);
    openCards.add(t.id);
  }
}

// ---------- dates ----------
// Stored as YYYY-MM-DD. Files may also use DD/MM/YYYY.
function toIso(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
function toMdac(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function addMonths(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}
function niceDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- storage ----------
async function load() {
  const got = await chrome.storage.local.get([STORE_KEY, LISTS_KEY]);
  if (got[STORE_KEY]) data = normalise(got[STORE_KEY]);
  if (got[LISTS_KEY]) lists = Object.assign({ countries: null, cities: {} }, got[LISTS_KEY]);
  if (data.travellers.length === 1) openCards.add(data.travellers[0].id);
  ensureTraveller();
}
function scheduleSave() {
  $('saveStatus').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await chrome.storage.local.set({ [STORE_KEY]: data });
    const time = new Date().toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' });
    $('saveStatus').textContent = 'Saved in this browser · ' + time;
  }, 300);
}
function saveLists() { chrome.storage.local.set({ [LISTS_KEY]: lists }); }

// Accepts our own files and reasonably hand-edited ones.
function normalise(src) {
  const out = emptyData();
  const trip = src && typeof src.trip === 'object' ? src.trip : {};
  TRIP_FIELDS.forEach((f) => {
    const v = trip[f.k] == null ? '' : String(trip[f.k]);
    out.trip[f.k] = f.type === 'date' ? toIso(v) : v;
  });
  const arr = Array.isArray(src && src.travellers) ? src.travellers : [];
  out.travellers = arr.filter((t) => t && typeof t === 'object').map((t) => {
    const n = emptyTraveller();
    TRAVELLER_FIELDS.forEach((f) => {
      const v = t[f.k] == null ? '' : String(t[f.k]);
      n[f.k] = f.type === 'date' ? toIso(v) : v;
    });
    n.submitted = !!t.submitted;
    return n;
  });
  return out;
}
function exportable() {
  return {
    format: FORMAT,
    version: 1,
    savedAt: new Date().toISOString(),
    trip: { ...data.trip },
    travellers: data.travellers.map(({ id, ...rest }) => rest),
  };
}

// ---------- checks ----------
function checksFor(t) {
  const out = [];
  const missing = TRAVELLER_FIELDS.filter((f) => f.req && !String(t[f.k] || '').trim()).map((f) => f.label);
  if (missing.length) out.push('Missing: ' + missing.join(', '));
  const tripMissing = TRIP_FIELDS.filter((f) => f.req && !String(data.trip[f.k] || '').trim()).map((f) => f.label);
  if (tripMissing.length) out.push('Trip details missing: ' + tripMissing.join(', '));
  if (t.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email)) out.push('Email address looks wrong.');
  const arr = data.trip.arrivalDate;
  if (t.passportExpiry && arr && t.passportExpiry < addMonths(arr, 6)) {
    out.push('Passport expires less than 6 months after arrival. Malaysia usually requires 6 months’ validity.');
  }
  return out;
}
function tripChecks() {
  const out = [];
  const a = data.trip.arrivalDate, d = data.trip.departureDate;
  if (a && d && d < a) out.push('Departure date is before arrival date.');
  if (a) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(a + 'T00:00:00') - today) / 86400000);
    if (days < 0) out.push('Arrival date is in the past.');
    else if (days > 3) out.push('Arrival is ' + days + ' days away. MDAC normally only accepts arrivals within the next 3 days, so the form may refuse this date until then.');
  }
  return out;
}

// ---------- rendering ----------
function countryOptions() { return lists.countries && lists.countries.length ? lists.countries : FALLBACK_COUNTRIES; }
function renderDatalists() {
  $('countryList').innerHTML = '';
  countryOptions().forEach(([code, name]) => {
    const o = document.createElement('option');
    o.value = name; o.label = code;
    $('countryList').appendChild(o);
  });
  $('cityList').innerHTML = '';
  (lists.cities[data.trip.state] || []).forEach((c) => {
    const o = document.createElement('option'); o.value = c;
    $('cityList').appendChild(o);
  });
}

function fieldEl(f, obj, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'field' + (f.wide ? ' wide' : '');
  const id = 'f_' + uid();
  const label = document.createElement('label');
  label.htmlFor = id;
  label.innerHTML = '';
  label.append(f.label);
  if (f.req) { const r = document.createElement('span'); r.className = 'req'; r.textContent = ' *'; label.append(r); }
  let input;
  if (f.type === 'select') {
    input = document.createElement('select');
    const blank = document.createElement('option'); blank.value = ''; blank.textContent = 'Choose…';
    input.appendChild(blank);
    const optList = [...f.opts];
    if (obj[f.k] && !optList.includes(obj[f.k])) optList.push(obj[f.k]); // keep unusual values from a file
    optList.forEach((o) => { const op = document.createElement('option'); op.value = o; op.textContent = o; input.appendChild(op); });
  } else {
    input = document.createElement('input');
    input.type = f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : 'text';
    if (f.type === 'country') input.setAttribute('list', 'countryList');
    if (f.type === 'city') input.setAttribute('list', 'cityList');
    if (f.max) input.maxLength = f.max;
    if (f.ph) input.placeholder = f.ph;
    if (f.type === 'country') input.placeholder = 'Start typing, e.g. SINGAPORE';
    input.autocomplete = 'off';
    input.spellcheck = false;
  }
  input.id = id;
  input.value = obj[f.k] || '';
  input.dataset.key = f.k;
  const markMissing = () => wrap.classList.toggle('missing', !!f.req && !String(input.value).trim());
  markMissing();
  input.addEventListener(f.type === 'select' || f.type === 'date' ? 'change' : 'input', () => {
    let v = input.value;
    if (f.upper || f.type === 'country' || f.type === 'city') {
      const pos = input.selectionStart;
      v = v.toUpperCase();
      if (input.value !== v) { input.value = v; try { input.setSelectionRange(pos, pos); } catch (e) { /* date */ } }
    }
    if (f.digits) { const d = v.replace(/[^0-9]/g, ''); if (d !== v) { v = d; input.value = d; } }
    obj[f.k] = v;
    markMissing();
    onChange(f.k);
  });
  wrap.append(label, input);
  return wrap;
}

function renderTrip() {
  const box = $('tripFields');
  box.innerHTML = '';
  TRIP_FIELDS.forEach((f) => box.appendChild(fieldEl(f, data.trip, (k) => {
    if (k === 'state') renderDatalists();
    scheduleSave();
    renderTripChecks();
    refreshAllChecks();
  })));
  const checks = document.createElement('div');
  checks.id = 'tripChecks';
  checks.className = 'checks field wide';
  box.appendChild(checks);
  renderTripChecks();
}
function renderTripChecks() {
  const el = $('tripChecks');
  if (!el) return;
  el.innerHTML = '';
  tripChecks().forEach((c) => { const d = document.createElement('div'); d.textContent = c; el.appendChild(d); });
}

function renderTravellers() {
  const box = $('travellers');
  box.innerHTML = '';
  $('travellerCount').textContent = data.travellers.length
    ? `${data.travellers.filter((t) => t.submitted).length} of ${data.travellers.length} submitted` : '';
  $('noTravellers').hidden = data.travellers.length > 0;
  data.travellers.forEach((t, i) => box.appendChild(cardEl(t, i)));
  renderFillBar();
}

function cardEl(t, i) {
  const card = document.createElement('div');
  card.className = 'card' + (openCards.has(t.id) ? ' open' : '') + (t.submitted ? ' done' : '');
  card.dataset.id = t.id;

  const head = document.createElement('div');
  head.className = 'card-head';
  head.innerHTML = `<span class="num">${i + 1}</span><span class="who"></span><span class="badge"></span><span class="chev">▶</span>`;
  head.addEventListener('click', () => {
    if (openCards.has(t.id)) openCards.delete(t.id); else openCards.add(t.id);
    card.classList.toggle('open');
  });
  card.appendChild(head);

  const body = document.createElement('div');
  body.className = 'card-body';
  const fields = document.createElement('div');
  fields.className = 'fields';
  TRAVELLER_FIELDS.forEach((f) => fields.appendChild(fieldEl(f, t, () => {
    scheduleSave();
    updateCardHead(card, t);
    renderChecks(card, t);
    renderFillBar();
  })));
  body.appendChild(fields);

  const checks = document.createElement('div');
  checks.className = 'checks';
  body.appendChild(checks);

  const sub = document.createElement('label');
  sub.className = 'submitted';
  const cb = document.createElement('input');
  cb.type = 'checkbox'; cb.checked = !!t.submitted;
  cb.addEventListener('change', () => {
    t.submitted = cb.checked;
    scheduleSave();
    card.classList.toggle('done', t.submitted);
    updateCardHead(card, t);
    $('travellerCount').textContent = `${data.travellers.filter((x) => x.submitted).length} of ${data.travellers.length} submitted`;
    if (t.submitted && $('fillWho').value === t.id) { fillWhoId = null; }
    renderFillBar();
  });
  sub.append(cb, " I've submitted this traveller's card");
  body.appendChild(sub);

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const fillBtn = document.createElement('button');
  fillBtn.type = 'button';
  fillBtn.className = 'btn primary fill-btn';
  fillBtn.addEventListener('click', () => fillFor(t, card, fillBtn));
  const spacer = document.createElement('span'); spacer.className = 'spacer';
  const dupBtn = document.createElement('button');
  dupBtn.type = 'button'; dupBtn.className = 'btn small'; dupBtn.textContent = 'Duplicate';
  dupBtn.title = 'Make a new traveller with the same details (name and passport left blank)';
  dupBtn.addEventListener('click', () => duplicateTraveller(t));
  const delBtn = document.createElement('button');
  delBtn.type = 'button'; delBtn.className = 'btn small ghost'; delBtn.textContent = 'Remove';
  delBtn.addEventListener('click', () => removeTraveller(t));
  actions.append(fillBtn, spacer, dupBtn, delBtn);
  body.appendChild(actions);

  const result = document.createElement('div');
  result.className = 'result-box';
  body.appendChild(result);
  card.appendChild(body);

  updateCardHead(card, t);
  renderChecks(card, t);
  if (fillState[t.id]) renderResult(card, fillState[t.id]);
  return card;
}

function displayName(t) { return String(t.name || '').trim(); }
function updateCardHead(card, t) {
  const who = card.querySelector('.who');
  const name = displayName(t);
  who.textContent = name || 'Unnamed traveller';
  who.classList.toggle('unnamed', !name);
  const badge = card.querySelector('.badge');
  const fs = fillState[t.id];
  badge.className = 'badge' + (t.submitted ? ' done' : fs && fs.ok ? ' filled' : '');
  badge.textContent = t.submitted ? 'Submitted' : fs && fs.ok ? 'Filled, not submitted' : 'Not filled';
  const btn = card.querySelector('.fill-btn');
  if (btn && !btn.disabled) btn.textContent = 'Fill form with ' + (name ? name.split(/\s+/)[0] : 'this traveller');
}
function renderChecks(card, t) {
  const el = card.querySelector('.checks');
  el.innerHTML = '';
  checksFor(t).forEach((c) => { const d = document.createElement('div'); d.textContent = c; el.appendChild(d); });
}
function refreshAllChecks() {
  document.querySelectorAll('.card').forEach((card) => {
    const t = data.travellers.find((x) => x.id === card.dataset.id);
    if (t) renderChecks(card, t);
  });
}

// ---------- traveller actions ----------
function addTraveller() {
  const t = emptyTraveller();
  const prev = data.travellers[data.travellers.length - 1];
  if (prev) { // families usually share these
    ['nationality', 'placeOfBirth', 'email', 'mobileCode', 'mobile'].forEach((k) => { t[k] = prev[k]; });
  }
  data.travellers.push(t);
  openCards.add(t.id);
  scheduleSave();
  renderTravellers();
  const card = document.querySelector(`.card[data-id="${t.id}"]`);
  if (card) { card.scrollIntoView({ block: 'nearest' }); const first = card.querySelector('input'); if (first) first.focus(); }
}
function duplicateTraveller(src) {
  const t = { ...src, id: uid(), name: '', passportNo: '', dob: '', passportExpiry: '', submitted: false };
  const idx = data.travellers.indexOf(src);
  data.travellers.splice(idx + 1, 0, t);
  openCards.add(t.id);
  scheduleSave();
  renderTravellers();
}
function removeTraveller(t) {
  const idx = data.travellers.indexOf(t);
  if (idx < 0) return;
  data.travellers.splice(idx, 1);
  delete fillState[t.id];
  scheduleSave();
  renderTravellers();
  toast(`Removed ${displayName(t) || 'traveller ' + (idx + 1)}.`, 'Undo', () => {
    data.travellers.splice(Math.min(idx, data.travellers.length), 0, t);
    scheduleSave();
    renderTravellers();
  });
}

// ---------- filling ----------
function buildJob(t) {
  const trip = data.trip;
  return {
    traveller: {
      name: t.name.trim(), passportNo: t.passportNo.trim(), dob: toMdac(t.dob), nationality: t.nationality,
      placeOfBirth: t.placeOfBirth, sex: t.sex, passportExpiry: toMdac(t.passportExpiry), email: t.email.trim(),
      mobileCode: t.mobileCode, mobile: t.mobile,
    },
    trip: {
      arrivalDate: toMdac(trip.arrivalDate), departureDate: toMdac(trip.departureDate), travelMode: trip.travelMode,
      flightNo: trip.flightNo, embark: trip.embark, accommodationType: trip.accommodationType,
      address1: trip.address1, address2: trip.address2, state: trip.state, city: trip.city, postcode: trip.postcode,
    },
  };
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
function isMdacUrl(url) { return !!url && url.startsWith('https://imigresen-online.imi.gov.my/mdac/'); }

let fillWhoId = null;
function renderFillBar() {
  const sel = $('fillWho');
  if (!data.travellers.some((t) => t.id === fillWhoId)) {
    const next = data.travellers.find((t) => !t.submitted) || data.travellers[0];
    fillWhoId = next ? next.id : null;
  }
  sel.innerHTML = '';
  data.travellers.forEach((t, i) => {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = `${i + 1}. ${displayName(t) || 'Unnamed traveller'}${t.submitted ? ' (submitted)' : ''}`;
    sel.appendChild(o);
  });
  if (fillWhoId) sel.value = fillWhoId;
  $('fillBtn').disabled = !data.travellers.length;
}

async function fillFromBar() {
  const t = data.travellers.find((x) => x.id === $('fillWho').value);
  if (!t) return;
  const card = document.querySelector(`.card[data-id="${t.id}"]`);
  const btn = $('fillBtn');
  const msg = $('fillMsg');
  btn.disabled = true; btn.textContent = 'Filling…';
  msg.className = 'fillbar-msg'; msg.textContent = '';
  const fs = await fillFor(t, card, card.querySelector('.fill-btn'));
  btn.disabled = false; btn.textContent = 'Fill MDAC form';
  const who = displayName(t) || 'this traveller';
  msg.innerHTML = '';
  const showBtn = document.createElement('button');
  showBtn.type = 'button'; showBtn.textContent = 'Show details';
  showBtn.addEventListener('click', () => {
    openCards.add(t.id); card.classList.add('open');
    card.querySelector('.result-box').scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  if (fs.notPage || fs.error === 'not-form') {
    msg.className = 'fillbar-msg bad';
    msg.append('This tab isn\u2019t the MDAC form. ');
    const open = document.createElement('button'); open.type = 'button'; open.textContent = 'Open the MDAC form in this tab';
    open.addEventListener('click', async () => { const tab = await currentTab(); if (tab) chrome.tabs.update(tab.id, { url: MDAC_URL }); });
    msg.append(open);
    return;
  }
  if (!fs.ok) { msg.className = 'fillbar-msg bad'; msg.append('Couldn\u2019t fill the form. ', showBtn); return; }
  const warns = fs.results.filter((r) => r.status === 'warn').length;
  const oks = fs.results.filter((r) => r.status === 'ok').length;
  if (warns) {
    msg.className = 'fillbar-msg warn';
    msg.append(`Filled ${oks} fields for ${who}; ${warns} need${warns === 1 ? 's' : ''} your attention. `, showBtn);
  } else {
    msg.className = 'fillbar-msg ok';
    msg.append(`Filled ${oks} fields for ${who}. Check the form, drag the slider, then press Submit. `, showBtn);
  }
}

async function fillFor(t, card, btn) {
  const tab = await currentTab();
  if (!tab || !isMdacUrl(tab.url)) {
    fillState[t.id] = { ok: false, notPage: true, tabId: tab && tab.id };
    renderResult(card, fillState[t.id]);
    return fillState[t.id];
  }
  btn.disabled = true;
  btn.textContent = 'Filling…';
  let res;
  try {
    const [inj] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN', func: mdacFill, args: [buildJob(t)],
    });
    res = inj && inj.result;
  } catch (e) {
    res = { ok: false, error: String(e && e.message || e) };
  }
  btn.disabled = false;
  if (res && res.ok) {
    if (res.countries && res.countries.length) lists.countries = res.countries;
    if (res.cityOptions && res.cityOptions.length && res.state) lists.cities[res.state] = res.cityOptions;
    saveLists();
    renderDatalists();
  }
  fillState[t.id] = res && res.ok
    ? { ok: true, results: res.results, at: new Date() }
    : { ok: false, error: res && res.error, tabId: tab.id };
  renderResult(card, fillState[t.id]);
  updateCardHead(card, t);
  return fillState[t.id];
}

function renderResult(card, fs) {
  const box = card.querySelector('.result-box');
  box.innerHTML = '';
  const div = document.createElement('div');
  if (fs.notPage || fs.error === 'not-form') {
    div.className = 'result bad';
    div.innerHTML = `<h3>This tab isn't the MDAC registration form.</h3>
      <div>Open the form, then press Fill again.</div>
      <div class="bar-actions"><button type="button" class="btn small open-mdac">Open the MDAC form in this tab</button></div>`;
    div.querySelector('.open-mdac').addEventListener('click', async () => {
      const tab = await currentTab();
      if (tab) chrome.tabs.update(tab.id, { url: MDAC_URL });
    });
  } else if (!fs.ok) {
    div.className = 'result bad';
    div.innerHTML = '<h3>Couldn’t fill the form.</h3><div class="msg"></div>';
    div.querySelector('.msg').textContent = fs.error || 'Unknown error. Reload the MDAC page and try again.';
  } else {
    const warns = fs.results.filter((r) => r.status === 'warn');
    const skips = fs.results.filter((r) => r.status === 'skip');
    const oks = fs.results.filter((r) => r.status === 'ok');
    div.className = 'result ' + (warns.length ? 'warn' : 'ok');
    const h = document.createElement('h3');
    h.textContent = warns.length
      ? `Filled ${oks.length} fields. ${warns.length} need${warns.length === 1 ? 's' : ''} your attention:`
      : `Filled ${oks.length} fields.`;
    div.appendChild(h);
    const list = (items, cls) => {
      const ul = document.createElement('ul');
      items.forEach((r) => { const li = document.createElement('li'); li.className = cls; li.textContent = `${r.label}: ${r.msg}`; ul.appendChild(li); });
      return ul;
    };
    if (warns.length) div.appendChild(list(warns, 'warn'));
    if (skips.length) div.appendChild(list(skips, 'skip'));
    const next = document.createElement('div');
    next.style.marginTop = '6px';
    next.innerHTML = '<b>Next:</b> check the form, drag the slider puzzle, then press Submit on the page.';
    div.appendChild(next);
    const det = document.createElement('details');
    det.innerHTML = '<summary>Show every filled field</summary>';
    det.appendChild(list(oks.map((r) => ({ ...r, msg: r.msg || 'filled' })), ''));
    div.appendChild(det);
  }
  box.appendChild(div);
}

// ---------- file open / save ----------
function fileName() {
  const d = data.trip.arrivalDate || new Date().toISOString().slice(0, 10);
  return `mdac-details-${d}.json`;
}
async function saveFile() {
  const json = JSON.stringify(exportable(), null, 2);
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName(), types: [{ description: 'JSON file', accept: { 'application/json': ['.json'] } }],
      });
      const w = await handle.createWritable();
      await w.write(json); await w.close();
      toast(`Saved ${handle.name}. It contains passport numbers, so keep it somewhere private.`);
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // user cancelled
      // otherwise fall through to a normal download
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = fileName();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`Downloaded ${fileName()}. It contains passport numbers, so keep it somewhere private.`);
}

function openFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try { parsed = JSON.parse(reader.result); } catch (e) {
      return showImportBar(`${file.name} isn't a valid JSON file.`, null);
    }
    if (!parsed || (typeof parsed.trip !== 'object' && !Array.isArray(parsed.travellers))) {
      return showImportBar(`${file.name} doesn't look like an MDAC details file (no "trip" or "travellers").`, null);
    }
    const incoming = normalise(parsed);
    const filled = (o, fields) => fields.some((f) => String(o[f.k] || '').trim());
    const hasCurrent = filled(data.trip, TRIP_FIELDS) || data.travellers.some((t) => filled(t, TRAVELLER_FIELDS));
    if (!hasCurrent) return applyImport(incoming, file.name);
    pendingImport = { incoming, name: file.name };
    showImportBar(
      `Replace your current details (${data.travellers.length} traveller${data.travellers.length === 1 ? '' : 's'}) with ${file.name} (${incoming.travellers.length} traveller${incoming.travellers.length === 1 ? '' : 's'})?`,
      true,
    );
  };
  reader.readAsText(file);
}
function showImportBar(msg, confirmable) {
  const bar = $('importBar');
  bar.hidden = false;
  bar.className = 'bar ' + (confirmable ? 'warn' : 'bad');
  bar.innerHTML = '';
  const m = document.createElement('div'); m.textContent = msg; bar.appendChild(m);
  const acts = document.createElement('div'); acts.className = 'bar-actions';
  if (confirmable) {
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn small primary';
    yes.textContent = 'Replace current details';
    yes.addEventListener('click', () => { const p = pendingImport; pendingImport = null; bar.hidden = true; applyImport(p.incoming, p.name); });
    acts.appendChild(yes);
  }
  const no = document.createElement('button'); no.type = 'button'; no.className = 'btn small';
  no.textContent = confirmable ? 'Cancel' : 'Close';
  no.addEventListener('click', () => { pendingImport = null; bar.hidden = true; });
  acts.appendChild(no);
  bar.appendChild(acts);
}
function applyImport(incoming, name) {
  undoSnapshot = JSON.parse(JSON.stringify(data));
  data = incoming;
  fillState = {};
  openCards = new Set(data.travellers.length === 1 ? [data.travellers[0].id] : []);
  scheduleSave();
  renderAll();
  toast(`Opened ${name}: ${data.travellers.length} traveller${data.travellers.length === 1 ? '' : 's'}.`, 'Undo', () => {
    data = undoSnapshot; fillState = {}; scheduleSave(); renderAll();
  });
}

// ---------- toast ----------
let toastTimer = null;
function toast(msg, actionLabel, action) {
  const el = $('toast');
  el.innerHTML = '';
  const span = document.createElement('span'); span.textContent = msg; el.appendChild(span);
  if (actionLabel) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = actionLabel;
    b.addEventListener('click', () => { el.hidden = true; action(); });
    el.appendChild(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, actionLabel ? 10000 : 5000);
}

// ---------- page list refresh ----------
// If the MDAC form is open in the current tab, read its country list once so names match exactly.
async function refreshListsFromPage() {
  try {
    const tab = await currentTab();
    if (!tab || !isMdacUrl(tab.url)) return;
    const [inj] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: mdacReadLists });
    if (inj && inj.result && inj.result.length) {
      lists.countries = inj.result;
      saveLists();
      renderDatalists();
    }
  } catch (e) { /* page not ready; ignore */ }
}

function renderAll() {
  ensureTraveller();
  renderDatalists();
  renderTrip();
  renderTravellers();
}

// ---------- wire up ----------
document.addEventListener('DOMContentLoaded', async () => {
  await load();
  renderAll();
  $('saveStatus').textContent = 'Saved in this browser';
  $('addTravellerBtn').addEventListener('click', addTraveller);
  $('fillBtn').addEventListener('click', fillFromBar);
  $('fillWho').addEventListener('change', (e) => { fillWhoId = e.target.value; $('fillMsg').textContent = ''; });
  $('saveFileBtn').addEventListener('click', saveFile);
  $('openFileBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) openFile(f);
    e.target.value = '';
  });
  $('clearAllBtn').addEventListener('click', () => { $('clearBar').hidden = false; });
  $('clearCancelBtn').addEventListener('click', () => { $('clearBar').hidden = true; });
  $('clearConfirmBtn').addEventListener('click', () => {
    undoSnapshot = JSON.parse(JSON.stringify(data));
    data = emptyData(); fillState = {}; openCards = new Set();
    $('clearBar').hidden = true;
    scheduleSave(); renderAll();
    toast('Removed all details from this browser.', 'Undo', () => { data = undoSnapshot; scheduleSave(); renderAll(); });
  });
  refreshListsFromPage();
  chrome.tabs.onActivated.addListener(refreshListsFromPage);
  chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'complete') refreshListsFromPage(); });
});
