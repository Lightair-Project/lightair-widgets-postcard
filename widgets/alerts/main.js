// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Postcard's theme and icons, shared by every widget in the pack.
var PC = (function () {
  var root = document.documentElement;
  var KINDS = ['follow', 'sub', 'paid', 'cheer', 'raid', 'redeem'];
  var PALETTES = {
    classic: ['#5C6B3C', '#2F5D8A', '#B3402E', '#8A5A00', '#2E6F6B', '#6B3F5E'],
    airmail: ['#2F5D8A', '#B3402E', '#1F4468', '#8E2F22', '#2F5D8A', '#1F4468'],
    sepia: ['#7A4E2D', '#5C4033', '#8B5A2B', '#6B4423', '#7A4E2D', '#5C4033']
  };
  function rgb(hex) {
    var h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var op = Math.max(70, Math.min(100, +f.plateOpacity || 96)) / 100;
    var accent = /^#[0-9a-f]{3,8}$/i.test(String(f.accent || '').trim()) ? f.accent.trim() : '#B3402E';
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--plate', 'rgba(246,238,220,' + op + ')');
    set('--kraft', 'rgba(210,178,124,' + op + ')');
    set('--accent', accent);
    set('--accent-ink', lum(rgb(accent)) > 0.35 ? '#2E2118' : '#F6EEDC');
    set('--fz', Math.max(22, Math.min(34, +f.textSize || 22)) + 'px');
    var pal = PALETTES[String(f.palette || '').toLowerCase()] || PALETTES.classic;
    KINDS.forEach(function (k, i) { set('--st-' + k, pal[i]); });
  }
  Kit.onFields(theme);

  var paths = {
    follow: '<circle cx="20" cy="15" r="7"/><path d="M6 41c0-8 6-13 14-13s14 5 14 13"/><path d="M38 13v12M32 19h12"/>',
    sub: '<polygon points="24,5 29.5,17.5 43,19 33,28.5 36,42 24,35 12,42 15,28.5 5,19 18.5,17.5"/>',
    paid: '<circle cx="24" cy="24" r="18"/><path d="M24 12v24M30 18c-2-3-12-3-12 2s12 3 12 8-10 5-12 2"/>',
    cheer: '<polygon points="24,5 42,19 24,43 6,19"/><path d="M6 19h36M17 19l7-14 7 14M17 19l7 24M31 19l-7 24"/>',
    raid: '<path d="M12 5v39"/><path d="M12 8h27l-7 9 7 9H12"/>',
    redeem: '<rect x="7" y="21" width="34" height="22"/><rect x="4" y="14" width="40" height="7"/><path d="M24 14v29M24 14c-5-9-14-5-9 0M24 14c5-9 14-5 9 0"/>',
    mail: '<rect x="5" y="10" width="38" height="28" rx="3"/><path d="M6 12l18 15 18-15"/>'
  };
  function icon(name, size, sw) {
    return '<svg class="ic" viewBox="0 0 48 48" aria-hidden="true" style="width:' + size + 'px;height:' + size + 'px;stroke-width:' + (sw || 4) + '">' + (paths[name] || '') + '</svg>';
  }
  var WORDS = { follow: 'FOLLOW', sub: 'SUB', paid: 'DONATION', cheer: 'CHEER', raid: 'RAID', redeem: 'REDEEM' };
  function word(k, f) { return String((f && f[k + 'Text']) || WORDS[k] || k).toUpperCase(); }
  function nameColour(n) {
    var h = 0, C = ['#8E2F22', '#2F5D8A', '#4A5A2A', '#6B3F5E', '#2E6F6B'];
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return C[h % 5];
  }
  // a small number from 0 to 1 that stays the same for the same text (for each card's tilt)
  function seed(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return (h % 1000) / 1000; }
  return { icon: icon, word: word, nameColour: nameColour, seed: seed };
})();

// Postcard alerts: a postcard with the sender's name in script, a stamp for the kind (colour,
// icon, value, word) and a postmark with the place and the date. The stamp drops in and the
// postmark fades in a moment later; the card fades out.
var card = document.getElementById('card');
var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// the number or short text on the stamp: "+1", "7 MO", "$25", "500", "x142", "300"
function stampValue(e, k) {
  var a = Kit.amount(e);
  switch (k) {
    case 'follow': return '+1';
    case 'sub': var m = /(\d+)\s*month/i.exec(a); return m ? m[1] + ' MO' : '+1';
    case 'paid': return a.replace(/\.00$/, '');
    case 'cheer': return e.paid ? String(Math.round(e.paid.amount)) : a;
    case 'raid': return 'x' + ((e.kind && e.kind.viewers) || 0);
    case 'redeem': return e.paid ? String(Math.round(e.paid.amount)) : '';
  }
  return '';
}
function headline(e, k, f) {
  var a = Kit.amount(e);
  switch (k) {
    case 'follow': return f.followLine || 'is now following';
    case 'sub': return a ? 'subscribed for ' + a : 'subscribed';
    case 'paid': return 'sent ' + a;
    case 'cheer': return 'cheered ' + a;
    case 'raid': var rv = (e.kind && e.kind.viewers) || 0; return 'is raiding with ' + rv + (rv === 1 ? ' viewer' : ' viewers');
    case 'redeem': return 'redeemed: ' + (e.headline || e.text || 'a reward');
  }
  return '';
}
function postmark(e, f) {
  var d = new Date(e.ts_ms || Date.now()), t = (String(f.place || '').toUpperCase() + (f.place ? ' · ' : '') + 'POST OFFICE ·').toUpperCase();
  var p = document.getElementById('pmpath'), size = Math.max(8, Math.min(13, 13 * 29 / t.length));
  p.textContent = t;
  document.getElementById('pmtext').setAttribute('font-size', size);
  document.getElementById('pmd').textContent = d.getDate() + ' ' + MONTHS[d.getMonth()];
  document.getElementById('pmy').textContent = d.getFullYear();
}
Kit.alerts({
  outMs: 300,
  show: function (e, k, f) {
    document.getElementById('face').style.background = 'var(--st-' + k + ')';
    document.getElementById('sic').innerHTML = PC.icon(k, 84, 2.6);
    var v = stampValue(e, k), el = document.getElementById('val');
    el.textContent = v;
    el.style.fontSize = v.length > 7 ? '24px' : v.length > 5 ? '32px' : '40px';
    var wd = PC.word(k, f), wEl = document.getElementById('wd');
    wEl.textContent = wd;
    wEl.style.fontSize = wd.length > 10 ? '16px' : wd.length > 8 ? '18px' : '22px';
    document.getElementById('from').textContent = f.fromWord || 'FROM';
    document.getElementById('who').textContent = Kit.name(e);
    document.getElementById('hl').textContent = headline(e, k, f);
    var m = '';
    if (k === 'redeem') {
      var spent = e.paid && e.paid.display ? Kit.esc('Spent ' + e.paid.display + '.') : '';
      var extra = f.showMessage !== false && e.text && e.text !== e.headline ? Kit.message(e, '1.3em') : '';
      m = spent && extra ? spent + ' ' + extra : spent || extra;
    } else if (f.showMessage !== false && e.text && k !== 'raid' && k !== 'follow') m = Kit.message(e, '1.3em');
    document.getElementById('msg').innerHTML = m;
    postmark(e, f);
    card.classList.remove('on');
    void card.offsetWidth;
    card.classList.add('on');
  },
  hide: function () { card.classList.remove('on'); }
});
