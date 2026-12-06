// These functions are injected into the MDAC page (main world) with chrome.scripting.
// They must be self-contained: no references to anything outside the function body.

// Fills the registration form. Never clicks Submit and never touches the slider captcha.
async function mdacFill(job) {
  const results = [];
  const add = (label, status, msg) => results.push({ label, status, msg: msg || '' });
  const $ = window.jQuery;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (n) => document.querySelector('[name="' + n + '"]');
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const fire = (el) => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Wait for the page's own AJAX calls (city list, phone code) to finish.
  const idle = async (timeout = 10000) => {
    const t0 = Date.now();
    await sleep(200);
    while (Date.now() - t0 < timeout) {
      if (!$ || !$.active) return true;
      await sleep(100);
    }
    return false;
  };
  const visible = (el) => !!(el && el.offsetParent !== null);

  if (!q('passNo') || !q('arrDt')) return { ok: false, error: 'not-form' };

  function text(name, label, value) {
    const el = q(name);
    if (!el) return add(label, 'warn', 'Field not found on the page.');
    let v = String(value || '').trim();
    if (!v) return add(label, 'skip', 'Left blank (no value saved).');
    if (el.maxLength > 0 && v.length > el.maxLength) {
      v = v.slice(0, el.maxLength);
      add(label, 'warn', 'Too long for this field; cut to ' + el.maxLength + ' characters. Check it.');
    }
    el.value = v;
    fire(el);
    if (!results.some((r) => r.label === label)) add(label, 'ok');
  }

  function date(name, label, value) {
    const el = q(name);
    if (!el) return add(label, 'warn', 'Field not found on the page.');
    const v = String(value || '').trim();
    if (!v) return add(label, 'skip', 'Left blank (no value saved).');
    el.value = v;
    const dp = $ && $(el).data('datepicker');
    if (dp) {
      try { $(el).datepicker('update', v); } catch (e) { /* fall back to plain value */ }
      try { $(el).datepicker('hide'); } catch (e) { /* ignore */ }
    }
    fire(el);
    if (el.value !== v) {
      el.value = v; // the picker may have rejected it; restore what we meant and flag it
      fire(el);
      add(label, 'warn', 'The date picker did not accept ' + v + ' (it may be outside the allowed range). Pick it yourself.');
    } else add(label, 'ok');
  }

  function pickOption(el, value) {
    const raw = String(value || '').trim();
    const cands = [raw, raw.replace(/\s*\(.*\)\s*$/, ''), (raw.match(/\(([A-Za-z0-9]+)\)/) || [])[1]]
      .filter(Boolean).map(norm);
    const opts = [...el.options].filter((o) => o.value.trim() !== '');
    const textOf = (o) => norm(o.text.replace(/^\s*\S+\s+-\s+/, ''));
    for (const c of cands) {
      let o = opts.find((x) => norm(x.value) === c);
      if (!o) o = opts.find((x) => norm(x.text) === c || textOf(x) === c);
      if (o) return o;
    }
    for (const c of cands) {
      const starts = opts.filter((x) => textOf(x).startsWith(c));
      if (starts.length === 1) return starts[0];
      const has = opts.filter((x) => textOf(x).includes(c));
      if (has.length === 1) return has[0];
    }
    return null;
  }

  async function select(name, label, value, waitAfter) {
    const el = q(name);
    if (!el) return add(label, 'warn', 'Field not found on the page.');
    if (!String(value || '').trim()) return add(label, 'skip', 'Left blank (no value saved).');
    const o = pickOption(el, value);
    if (!o) return add(label, 'warn', '"' + value + '" is not in this list. Choose it yourself.');
    el.value = o.value;
    fire(el);
    if (waitAfter && !(await idle())) add(label, 'warn', 'The page took too long to respond after this choice. Check the fields after it.');
    else add(label, 'ok', o.text.trim());
  }

  const t = job.traveller || {};
  const trip = job.trip || {};

  text('name', 'Full name', t.name);
  text('passNo', 'Passport number', t.passportNo);
  date('dob', 'Date of birth', t.dob);
  await select('nationality', 'Nationality', t.nationality, true);
  await select('pob', 'Place of birth', t.placeOfBirth, true);
  await select('sex', 'Sex', t.sex);
  date('passExpDte', 'Passport expiry', t.passportExpiry);
  text('email', 'Email', t.email);
  text('confirmEmail', 'Confirm email', t.email);

  // The page sets the phone country code from nationality / place of birth.
  if (String(t.mobileCode || '').trim()) {
    await select('region', 'Phone country code', String(t.mobileCode).replace(/^\+/, ''));
  } else {
    const r = q('region');
    if (r && !r.value) {
      const real = [...r.options].filter((o) => o.value.trim());
      if (real.length === 1) { r.value = real[0].value; fire(r); }
    }
    if (r && r.value) add('Phone country code', 'ok', 'Set by the page: ' + r.options[r.selectedIndex].text.trim());
    else add('Phone country code', 'warn', 'Not set. Choose it yourself, or save a code for this traveller.');
  }
  text('mobile', 'Mobile number', String(t.mobile || '').replace(/[^0-9]/g, ''));

  date('arrDt', 'Arrival date', trip.arrivalDate);
  date('depDt', 'Departure date', trip.departureDate);
  text('vesselNm', 'Flight / vessel no.', trip.flightNo);
  await select('trvlMode', 'Mode of travel', trip.travelMode);
  await select('embark', 'Last port of embarkation', trip.embark);

  let cityOptions = null;
  const accBox = document.getElementById('formAccommodation');
  if (accBox && !visible(accBox)) {
    add('Accommodation section', 'skip', 'Hidden by the page for this nationality, so not filled.');
  } else {
    await select('accommodationStay', 'Accommodation type', trip.accommodationType);
    text('accommodationAddress1', 'Address line 1', trip.address1);
    text('accommodationAddress2', 'Address line 2', trip.address2);
    await select('accommodationState', 'State', trip.state, true);
    const city = q('accommodationCity');
    if (city && String(trip.state || '').trim()) {
      const t0 = Date.now();
      while (city.options.length <= 1 && Date.now() - t0 < 8000) await sleep(150);
      cityOptions = [...city.options].filter((o) => o.value.trim()).map((o) => o.text.trim());
      if (!cityOptions.length) add('City', 'warn', 'The city list did not load. Choose the city yourself.');
      else await select('accommodationCity', 'City', trip.city);
    } else if (city) {
      add('City', 'skip', 'Needs a state first.');
    }
    text('accommodationPostcode', 'Postcode', trip.postcode);
  }

  const countries = q('nationality')
    ? [...q('nationality').options].filter((o) => o.value.trim())
        .map((o) => [o.value.trim(), o.text.trim().replace(/^\S+\s+-\s+/, '')])
    : null;

  const cap = document.querySelector('.slidercaptcha, #captcha');
  if (cap) cap.scrollIntoView({ block: 'center', behavior: 'smooth' });

  return { ok: true, results, countries, cityOptions, state: trip.state };
}

// Reads the country list from the page so the panel can offer the exact names.
function mdacReadLists() {
  const el = document.querySelector('[name="nationality"]');
  if (!el) return null;
  return [...el.options].filter((o) => o.value.trim())
    .map((o) => [o.value.trim(), o.text.trim().replace(/^\S+\s+-\s+/, '')]);
}
