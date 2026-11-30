/* Cost estimator (photo scanning and tape transfers).
 * Pure pricing logic (no DOM) so it can be tested in Node. All money is in cents. */
(function (root) {
  'use strict';

  var MINIMUM = 10000; // $100 minimum order
  var RUSH_PCT = 100;  // next-day rush adds this % of the scanning total (so the price doubles)

  // key, label (singular/plural-neutral), unit price in cents, group
  var RATES = {
    printSmall:  { label: 'Photo prints, up to 5x7',            unit: 75,  per: 'each' },
    printLarge:  { label: 'Photo prints, over 5x7',             unit: 125, per: 'each' },
    slide:       { label: '35mm slides & negatives',            unit: 200, per: 'each' },
    pageSmall:   { label: 'Album pages, up to 12x12"',          unit: 400, per: 'page' },
    pageLarge:   { label: 'Album pages, over 12x12"',           unit: 600, per: 'page' },
    crop:        { label: 'Individual photos cropped from album pages', unit: 50, per: 'each' },
    vhs:         { label: 'VHS tapes',                          unit: 3000, per: 'tape' },
    cassette:    { label: 'Audio cassettes',                    unit: 2000, per: 'tape' },
    cd:          { label: 'CDs',                                unit: 1000, per: 'disc' },
    dvd:         { label: 'DVDs',                               unit: 1500, per: 'disc' },
    archival:    { label: 'High DPI archival scan (2400 dpi)',  unit: 100, per: 'each' },
    color:       { label: 'Basic color correction',             unit: 50,  per: 'each' },
    ai:          { label: 'AI restoration',                     unit: 100, per: 'each' },
    manual:      { label: 'Manual restoration',                 unit: 500, per: 'each' },
    download:    { label: 'Digital download',                   unit: 0,    per: 'flat' },
    usb:         { label: 'USB thumb drive delivery',           unit: 3000, per: 'flat' },
    rush:        { label: 'Rush, next day',                     unit: 0,    per: 'flat' },
    slideshow:   { label: 'Video slideshow',                    unit: 5000, per: 'flat' }
  };

  var ORDER = ['printSmall', 'printLarge', 'slide', 'pageSmall', 'pageLarge', 'crop', 'vhs', 'cassette', 'cd', 'dvd', 'archival', 'color', 'ai', 'manual'];

  // Everything that can be color corrected: prints, album pages, and crops.
  var COLOR_ELIGIBLE = ['printSmall', 'printLarge', 'pageSmall', 'pageLarge', 'crop']; // slides already include color correction

  function toCount(v) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, 100000);
  }

  function formatMoney(cents) {
    var dollars = cents / 100;
    return '$' + dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function colorEligibleCount(input) {
    var total = 0;
    for (var i = 0; i < COLOR_ELIGIBLE.length; i++) total += toCount(input[COLOR_ELIGIBLE[i]]);
    return total;
  }

  // Delivery and extras can be combined. Digital download is free; a USB thumb drive and a
  // video slideshow are flat fees added after the minimum order. They only apply once
  // something is being scanned. With nothing chosen, delivery defaults to digital download.
  function estimate(input) {
    input = input || {};
    var lines = [];
    var subtotal = 0;
    for (var i = 0; i < ORDER.length; i++) {
      var key = ORDER[i];
      var qty = toCount(input[key]);
      if (!qty) continue;
      var amount = qty * RATES[key].unit;
      subtotal += amount;
      lines.push({ key: key, label: RATES[key].label, qty: qty, unit: RATES[key].unit, amount: amount });
    }
    var extrasCost = 0;
    if (subtotal > 0) {
      if (input.rush === true) {
        var rushAmt = Math.round(Math.max(subtotal, MINIMUM) * RUSH_PCT / 100);
        extrasCost += rushAmt;
        lines.push({ key: 'rush', label: 'Rush, next day (+' + RUSH_PCT + '%)', qty: 1, unit: rushAmt, amount: rushAmt });
      }
      var wantUsb = input.usb === true;
      var wantShow = input.slideshow === true;
      var wantDownload = input.download === true || (!wantUsb && !wantShow);
      var flat = [];
      if (wantDownload) flat.push('download');
      if (wantUsb) flat.push('usb');
      if (wantShow) flat.push('slideshow');
      flat.forEach(function (key) {
        extrasCost += RATES[key].unit;
        lines.push({ key: key, label: RATES[key].label, qty: 1, unit: RATES[key].unit, amount: RATES[key].unit });
      });
    }
    var minimumApplied = subtotal > 0 && subtotal < MINIMUM;
    var total = subtotal === 0 ? 0 : Math.max(subtotal, MINIMUM) + extrasCost;
    return {
      lines: lines,
      subtotal: subtotal,
      extrasCost: extrasCost,
      minimumApplied: minimumApplied,
      shortOfMinimum: minimumApplied ? MINIMUM - subtotal : 0,
      total: total
    };
  }

  // Turnaround: one person, in two-day blocks. A block covers up to 250 scans, or 4 tapes
  // (VHS or cassette), or 10 discs. Mixed orders add up. Album-page crops and touch-ups
  // are not counted.
  var SCAN_KEYS = ['printSmall', 'printLarge', 'slide', 'pageSmall', 'pageLarge'];
  function turnaround(input) {
    input = input || {};
    var blocks = 0;
    SCAN_KEYS.forEach(function (k) { blocks += toCount(input[k]) / 250; });
    blocks += (toCount(input.vhs) + toCount(input.cassette)) / 4;
    blocks += (toCount(input.cd) + toCount(input.dvd)) / 10;
    if (blocks === 0) return 0;
    if (input.rush === true) return 1;
    return Math.max(2, Math.ceil(blocks * 2));
  }

  function describe(result) {
    var out = [];
    result.lines.forEach(function (l) {
      if (RATES[l.key].per === 'flat') out.push('- ' + l.label + ' = ' + (l.amount ? formatMoney(l.amount) : 'Free'));
      else out.push('- ' + l.qty + ' × ' + l.label + ' @ ' + formatMoney(l.unit) + ' = ' + formatMoney(l.amount));
    });
    if (result.minimumApplied) {
      out.push('Subtotal: ' + formatMoney(result.subtotal) + ' (the minimum order is ' + formatMoney(MINIMUM) + ')');
    }
    out.push('Estimated total: ' + formatMoney(result.total));
    return out.join('\n');
  }

  var api = {
    RATES: RATES,
    ORDER: ORDER,
    MINIMUM: MINIMUM,
    RUSH_PCT: RUSH_PCT,
    COLOR_ELIGIBLE: COLOR_ELIGIBLE,
    toCount: toCount,
    formatMoney: formatMoney,
    colorEligibleCount: colorEligibleCount,
    estimate: estimate,
    turnaround: turnaround,
    describe: describe
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ScanEstimator = api;
})(typeof window !== 'undefined' ? window : globalThis);
