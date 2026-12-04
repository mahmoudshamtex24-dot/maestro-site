/* الماسترو: تسجيل الدخول بالإيميل + حفظ التقدم على كل الأجهزة (Firebase Auth + Firestore).
   - لو firebase-config.js فاضي: مفيش حاجة بتظهر والموقع بيشتغل زي ما هو.
   - التسجيل اختياري، كل محتوى الموقع مفتوح من غير حساب. */
(function () {
  'use strict';
  var CFG = window.MAESTRO_AUTH_CONFIG || {};
  var DEMO = !!CFG.demo;
  var REAL = !DEMO && !!(CFG.apiKey && CFG.authDomain && CFG.projectId && CFG.appId);
  if (!DEMO && !REAL) return;

  var FB_VER = '10.12.5';
  var KEYS = ['a1done', 'storie', 'lis', 'plays', 'tres', 'lad'];
  var origSet = Storage.prototype.setItem;
  var origRemove = Storage.prototype.removeItem;
  var ls; try { ls = window.localStorage; ls.getItem('x'); } catch (e) { return; }

  /* ---------- مزامنة التقدم ---------- */
  function readLocal() {
    var o = {};
    KEYS.forEach(function (k) {
      try { var v = ls.getItem(k); if (v) o[k] = JSON.parse(v); } catch (e) {}
    });
    return o;
  }
  function writeLocal(o) {
    KEYS.forEach(function (k) { if (o[k] !== undefined) { try { origSet.call(ls, k, JSON.stringify(o[k])); } catch (e) {} } });
  }
  function clearLocal() { KEYS.forEach(function (k) { try { origRemove.call(ls, k); } catch (e) {} }); }
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function mg(a, b) {
    if (a === undefined) return b;
    if (b === undefined) return a;
    if (typeof a === 'number' && typeof b === 'number') return Math.max(a, b);
    if (typeof a === 'boolean' && typeof b === 'boolean') return a || b;
    if (Array.isArray(a) && Array.isArray(b)) { var s = a.slice(); b.forEach(function (x) { if (s.indexOf(x) < 0) s.push(x); }); return s; }
    if (isObj(a) && isObj(b)) {
      var o = {};
      Object.keys(a).concat(Object.keys(b)).forEach(function (k) { if (!(k in o)) o[k] = mg(a[k], b[k]); });
      return o;
    }
    return a;
  }
  function mergeKey(k, a, b) {
    if (k === 'tres' && isObj(a) && isObj(b)) return (b.t || 0) > (a.t || 0) ? b : a;
    return mg(a, b);
  }
  function parseMap(m) {
    var o = {};
    Object.keys(m || {}).forEach(function (k) { try { o[k] = JSON.parse(m[k]); } catch (e) {} });
    return o;
  }
  function toMap(o) {
    var m = {};
    Object.keys(o).forEach(function (k) { if (o[k] !== undefined) m[k] = JSON.stringify(o[k]); });
    return m;
  }

  /* ---------- الخلفية: Firebase الحقيقي أو وضع تجريبي ---------- */
  function err(code) { var e = new Error(code); e.code = code; return Promise.reject(e); }

  function realAdapter() {
    var A = {}, fa, ff, auth, db;
    A.init = function () {
      var base = 'https://www.gstatic.com/firebasejs/' + FB_VER + '/';
      return Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]).then(function (m) {
        var app = m[0].initializeApp({ apiKey: CFG.apiKey, authDomain: CFG.authDomain, projectId: CFG.projectId, appId: CFG.appId });
        fa = m[1]; ff = m[2]; auth = fa.getAuth(app); db = ff.getFirestore(app);
        auth.languageCode = 'ar';
      });
    };
    A.onUser = function (cb) {
      fa.onAuthStateChanged(auth, function (u) { cb(u ? { uid: u.uid, email: u.email, verified: u.emailVerified } : null); });
    };
    A.signUp = function (e, p) {
      return fa.createUserWithEmailAndPassword(auth, e, p).then(function (c) { fa.sendEmailVerification(c.user).catch(function () {}); });
    };
    A.signIn = function (e, p) { return fa.signInWithEmailAndPassword(auth, e, p); };
    A.reset = function (e) { return fa.sendPasswordResetEmail(auth, e); };
    A.signOut = function () { return fa.signOut(auth); };
    A.resend = function () { return fa.sendEmailVerification(auth.currentUser); };
    A.load = function () {
      var d = ff.doc(db, 'users', auth.currentUser.uid);
      return ff.getDoc(d).then(function (s) { return s.exists() ? (s.data().progress || {}) : null; });
    };
    A.save = function (map) {
      var d = ff.doc(db, 'users', auth.currentUser.uid);
      return ff.setDoc(d, { progress: map, updatedAt: ff.serverTimestamp() }, { merge: true });
    };
    A.remove = function (pw) {
      var u = auth.currentUser;
      return fa.reauthenticateWithCredential(u, fa.EmailAuthProvider.credential(u.email, pw))
        .then(function () { return ff.deleteDoc(ff.doc(db, 'users', u.uid)); })
        .then(function () { return fa.deleteUser(u); });
    };
    return A;
  }

  function demoAdapter() {
    var A = {}, cb = null;
    function jget(k, d) { try { return JSON.parse(ls.getItem(k)) || d; } catch (e) { return d; } }
    function jset(k, v) { origSet.call(ls, k, JSON.stringify(v)); }
    function cur() { var e = ls.getItem('mdemo_session'); return e ? { uid: e, email: e, verified: false } : null; }
    function fire() { if (cb) cb(cur()); }
    A.init = function () { return Promise.resolve(); };
    A.onUser = function (f) { cb = f; setTimeout(fire, 0); };
    A.signUp = function (e, p) {
      if (!/^\S+@\S+\.\S+$/.test(e)) return err('auth/invalid-email');
      if (p.length < 6) return err('auth/weak-password');
      var u = jget('mdemo_users', {});
      if (u[e]) return err('auth/email-already-in-use');
      u[e] = p; jset('mdemo_users', u); origSet.call(ls, 'mdemo_session', e); fire(); return Promise.resolve();
    };
    A.signIn = function (e, p) {
      var u = jget('mdemo_users', {});
      if (u[e] !== p) return err('auth/invalid-credential');
      origSet.call(ls, 'mdemo_session', e); fire(); return Promise.resolve();
    };
    A.reset = function () { return Promise.resolve(); };
    A.signOut = function () { origRemove.call(ls, 'mdemo_session'); fire(); return Promise.resolve(); };
    A.resend = function () { return Promise.resolve(); };
    A.load = function () { var c = cur(); return Promise.resolve(c ? jget('mdemo_cloud_' + c.email, null) : null); };
    A.save = function (map) { var c = cur(); if (c) jset('mdemo_cloud_' + c.email, map); return Promise.resolve(); };
    A.remove = function (pw) {
      var c = cur(), u = jget('mdemo_users', {});
      if (!c || u[c.email] !== pw) return err('auth/invalid-credential');
      delete u[c.email]; jset('mdemo_users', u); origRemove.call(ls, 'mdemo_cloud_' + c.email); origRemove.call(ls, 'mdemo_session'); fire();
      return Promise.resolve();
    };
    return A;
  }

  var ad = DEMO ? demoAdapter() : realAdapter();
  var user = null, pushT = null, syncing = null, lastSync = null;

  function sync() {
    if (!user) return Promise.resolve(false);
    if (syncing) return syncing;
    var before = JSON.stringify(readLocal());
    syncing = ad.load().then(function (cloud) {
      var local = readLocal(), cl = parseMap(cloud), merged = {};
      KEYS.forEach(function (k) { var m = mergeKey(k, local[k], cl[k]); if (m !== undefined) merged[k] = m; });
      writeLocal(merged);
      var out = toMap(merged);
      var changedCloud = JSON.stringify(out) !== JSON.stringify(cloud || {});
      return (changedCloud ? ad.save(out) : Promise.resolve()).then(function () {
        lastSync = new Date();
        return JSON.stringify(readLocal()) !== before;
      });
    }).then(function (changed) { syncing = null; return changed; }, function (e) { syncing = null; console.warn('sync failed', e); return false; });
    return syncing;
  }
  function schedulePush() {
    if (!user) return;
    clearTimeout(pushT);
    pushT = setTimeout(function () { sync(); }, 3000);
  }
  Storage.prototype.setItem = function (k) {
    origSet.apply(this, arguments);
    if (this === ls && KEYS.indexOf(k) > -1) schedulePush();
  };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && user) { clearTimeout(pushT); sync(); } });

  /* ---------- الواجهة ---------- */
  var MSG = {
    'auth/invalid-email': 'الإيميل مش مكتوب صح.',
    'auth/missing-email': 'اكتب الإيميل الأول.',
    'auth/missing-password': 'اكتب كلمة السر.',
    'auth/weak-password': 'كلمة السر ضعيفة. اكتب ٦ حروف أو أرقام على الأقل.',
    'auth/email-already-in-use': 'الإيميل ده مسجّل قبل كده. جرّب تسجيل الدخول.',
    'auth/invalid-credential': 'الإيميل أو كلمة السر غلط.',
    'auth/wrong-password': 'الإيميل أو كلمة السر غلط.',
    'auth/user-not-found': 'الإيميل أو كلمة السر غلط.',
    'auth/too-many-requests': 'محاولات كتير. استنى شوية وجرّب تاني.',
    'auth/network-request-failed': 'مفيش اتصال بالإنترنت. جرّب تاني.',
    'auth/requires-recent-login': 'سجّل دخول تاني وبعدين جرّب.'
  };
  function errText(e) { console.warn(e); return MSG[e && e.code] || 'حصلت مشكلة. جرّب تاني بعد شوية.'; }

  function h(t, p, k) {
    var e = document.createElement(t); p = p || {};
    Object.keys(p).forEach(function (a) {
      if (a === 'class') e.className = p[a];
      else if (a === 'text') e.textContent = p[a];
      else if (a.slice(0, 2) === 'on') e.addEventListener(a.slice(2), p[a]);
      else e.setAttribute(a, p[a]);
    });
    (k || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  var CSS = '' +
    '.mauth-pill{display:inline-flex;align-items:center;gap:6px;border:1.5px solid rgba(245,196,81,.45);border-radius:999px;padding:4px 12px;background:transparent;color:#F5C451;font:800 14px Tajawal,"Segoe UI",Tahoma,sans-serif;cursor:pointer;text-decoration:none}' +
    '.mauth-fixed{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:10px;z-index:90;background:rgba(7,5,26,.85)}' +
    '#mauth-ov{position:fixed;inset:0;z-index:200;background:rgba(5,3,20,.78);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);display:none;align-items:flex-end;justify-content:center;padding:12px}' +
    '#mauth-ov.on{display:flex}' +
    '@media(min-width:600px){#mauth-ov{align-items:center}}' +
    '.mauth-card{width:100%;max-width:420px;max-height:92vh;overflow:auto;background:#14103A;border:1.5px solid rgba(245,196,81,.5);border-radius:22px;padding:18px;color:#F7F2FF;font-family:Tajawal,"Segoe UI",Tahoma,sans-serif;line-height:1.7;direction:rtl;text-align:right;box-shadow:0 20px 60px rgba(0,0,0,.6)}' +
    '.mauth-card h2{margin:0;font-size:21px;font-weight:900}' +
    '.mauth-row{display:flex;align-items:center;justify-content:space-between;gap:10px}' +
    '.mauth-x{width:34px;height:34px;border-radius:50%;border:1.5px solid rgba(255,255,255,.2);background:transparent;color:#F7F2FF;font-size:16px;cursor:pointer}' +
    '.mauth-card ul{margin:10px 0;padding:0 18px 0 0;color:#E3DBFA;font-size:15px}' +
    '.mauth-tabs{display:flex;gap:8px;margin:10px 0}' +
    '.mauth-tabs button{flex:1;padding:10px;border-radius:12px;border:1.5px solid rgba(255,255,255,.15);background:transparent;color:#F7F2FF;font:800 16px Tajawal,sans-serif;cursor:pointer}' +
    '.mauth-tabs button.on{border-color:#F5C451;background:rgba(245,196,81,.14);color:#F5C451}' +
    '.mauth-card label{display:block;font-weight:800;font-size:14px;margin:10px 0 4px;color:#B8ACE6}' +
    '.mauth-card input[type=email],.mauth-card input[type=password],.mauth-card input[type=text]{width:100%;padding:12px;border-radius:12px;border:1.5px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#fff;font:600 16px Poppins,Tajawal,sans-serif;direction:ltr;text-align:left}' +
    '.mauth-card input:focus{outline:none;border-color:#F5C451}' +
    '.mauth-chk{display:flex;gap:8px;align-items:flex-start;margin-top:10px;font-size:14px;color:#E3DBFA}' +
    '.mauth-chk input{margin-top:5px}' +
    '.mauth-btn1{display:block;width:100%;margin-top:12px;padding:13px;border:0;border-radius:14px;background:linear-gradient(135deg,#FFE7A6,#F5C451 45%,#C98F22);color:#1A0F00;font:900 17px Tajawal,sans-serif;cursor:pointer}' +
    '.mauth-btn1:disabled{opacity:.6;cursor:wait}' +
    '.mauth-btn2{display:block;width:100%;margin-top:8px;padding:11px;border-radius:14px;border:1.5px solid rgba(255,255,255,.2);background:transparent;color:#F7F2FF;font:800 15px Tajawal,sans-serif;cursor:pointer}' +
    '.mauth-btn2.danger{border-color:#FF6B81;color:#FF6B81}' +
    '.mauth-link{background:none;border:0;color:#F5C451;font:800 14px Tajawal,sans-serif;cursor:pointer;padding:6px 0;margin-top:6px}' +
    '.mauth-msg{min-height:22px;margin-top:10px;font-weight:800;font-size:14px}' +
    '.mauth-msg.err{color:#FF6B81}.mauth-msg.ok{color:#43D39E}' +
    '.mauth-demo{margin-top:12px;padding:8px 10px;border-radius:10px;background:rgba(255,107,129,.12);font-size:13px;color:#FFB3C0}' +
    '.mauth-stat{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.1);font-size:15px}' +
    '.mauth-stat b{font-family:Poppins,sans-serif;color:#FFE7A6}' +
    '.mauth-badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:800}' +
    '.mauth-badge.ok{background:rgba(67,211,158,.18);color:#43D39E}.mauth-badge.no{background:rgba(245,196,81,.16);color:#F5C451}' +
    '#mauth-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:300;background:#14103A;color:#F7F2FF;border:1.5px solid #F5C451;border-radius:14px;padding:10px 16px;font:800 15px Tajawal,sans-serif;max-width:92vw;display:none;text-align:center}' +
    '#mauth-toast.on{display:block}' +
    '#mauth-toast a{color:#F5C451;margin-inline-start:8px;cursor:pointer;text-decoration:underline}';

  var ov, card, toastEl, btns = [], mode = 'in', emailVal = '', toastT;

  function toast(msg, reload) {
    clearTimeout(toastT);
    toastEl.textContent = msg;
    if (reload) toastEl.appendChild(h('a', { text: 'حدّث الصفحة', onclick: function () { location.reload(); } }));
    toastEl.className = 'on';
    toastT = setTimeout(function () { toastEl.className = ''; }, reload ? 9000 : 4500);
  }
  function closeModal() { ov.className = ''; }
  function openModal() { render(); ov.className = 'on'; var f = card.querySelector('input'); if (f) setTimeout(function () { try { f.focus(); } catch (e) {} }, 50); }

  function labelBtns() {
    btns.forEach(function (b) {
      var txt = user ? 'حسابي' : 'دخول', ic = user ? '👤' : '🔑';
      b.el.textContent = '';
      if (b.kind === 'bb') { b.el.appendChild(h('span', { text: ic })); b.el.appendChild(document.createTextNode(txt)); }
      else b.el.textContent = ic + ' ' + txt;
    });
  }
  function mountButtons() {
    var navTop = document.querySelector('nav.top'), top = document.querySelector('.top'), bb = document.querySelector('.bottombar');
    function mk(tag, cls, kind, host) {
      var e = h(tag, { class: cls, href: '#', role: tag === 'a' ? 'button' : null });
      if (tag === 'button') e.setAttribute('type', 'button');
      e.addEventListener('click', function (ev) { ev.preventDefault(); openModal(); });
      host.appendChild(e); btns.push({ el: e, kind: kind });
    }
    if (navTop) mk('a', 'btn-line mauth-btn', 'nav', navTop);
    else if (top) mk('button', 'mauth-pill', 'pill', top);
    else mk('button', 'mauth-pill mauth-fixed', 'pill', document.body);
    if (bb) {
      mk('a', 'mauth-btn', 'bb', bb);
      document.head.appendChild(h('style', { text: '.bottombar{grid-template-columns:repeat(' + bb.children.length + ',1fr)!important}' }));
    }
    labelBtns();
  }

  function stats() {
    var L = readLocal();
    function cnt(o) { return isObj(o) ? Object.keys(o).filter(function (k) { return o[k]; }).length : 0; }
    var pb = L.plays || {};
    return [
      ['📚 دروس خلّصتها', cnt(L.a1done)],
      ['📖 قصص قريتها', cnt(L.storie)],
      ['🎧 نصوص سمعتها للآخر', cnt(L.lis)],
      ['🪜 سلالم خلّصتها', cnt(L.lad)],
      ['🎯 مستواك في الاختبار', (L.tres && L.tres.lvl) || '—'],
      ['🔤 أحسن نتيجة في ركّب الكلمة', pb.build ? pb.build.best + ' / 8' : '—'],
      ['🔗 أحسن نتيجة في وصّل الكلمة', pb.match ? '⭐'.repeat(pb.match.best) : '—']
    ];
  }

  function render() {
    card.textContent = '';
    var msg = h('div', { class: 'mauth-msg', role: 'alert' });
    function setMsg(t, k) { msg.textContent = t || ''; msg.className = 'mauth-msg ' + (k || ''); }
    var head = h('div', { class: 'mauth-row' }, [h('h2', { text: user ? 'حسابي' : 'حسابك في الماسترو' }), h('button', { class: 'mauth-x', type: 'button', 'aria-label': 'إغلاق', text: '✕', onclick: closeModal })]);
    card.appendChild(head);

    if (!user) {
      card.appendChild(h('ul', {}, [h('li', { text: 'تقدمك في الدروس والقصص يتحفظ على كل أجهزتك' }), h('li', { text: 'نتايج الاختبار والألعاب ما تضيعش' }), h('li', { text: 'تكمّل من حيث وقفت من أي موبايل أو كمبيوتر' })]));
      card.appendChild(h('div', { class: 'mauth-tabs' }, [
        h('button', { type: 'button', class: mode === 'in' ? 'on' : '', text: 'دخول', onclick: function () { emailVal = email.value; mode = 'in'; render(); } }),
        h('button', { type: 'button', class: mode === 'up' ? 'on' : '', text: 'حساب جديد', onclick: function () { emailVal = email.value; mode = 'up'; render(); } })
      ]));
      var email = h('input', { type: 'email', id: 'mauth-email', autocomplete: 'email', inputmode: 'email', required: 'required' });
      email.value = emailVal;
      var pass = h('input', { type: 'password', id: 'mauth-pass', autocomplete: mode === 'up' ? 'new-password' : 'current-password', minlength: '6', required: 'required' });
      var consent = h('input', { type: 'checkbox', id: 'mauth-consent' });
      var submit = h('button', { class: 'mauth-btn1', type: 'submit', text: mode === 'up' ? 'إنشاء الحساب' : 'دخول' });
      var form = h('form', { novalidate: 'novalidate' }, [
        h('label', { for: 'mauth-email', text: 'الإيميل' }), email,
        h('label', { for: 'mauth-pass', text: 'كلمة السر' + (mode === 'up' ? ' (٦ حروف أو أرقام على الأقل)' : '') }), pass,
        mode === 'up' ? h('label', { class: 'mauth-chk', for: 'mauth-consent' }, [consent, h('span', {}, ['قريت ', h('a', { href: 'privacy.html', target: '_blank', rel: 'noopener', text: 'سياسة الخصوصية' }), ' وموافق عليها.'])]) : null,
        msg, submit
      ]);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var em = email.value.trim().toLowerCase(), pw = pass.value;
        if (!em) return setMsg(MSG['auth/missing-email'], 'err');
        if (!pw) return setMsg(MSG['auth/missing-password'], 'err');
        if (mode === 'up' && !consent.checked) return setMsg('لازم توافق على سياسة الخصوصية الأول.', 'err');
        submit.disabled = true; setMsg('');
        (mode === 'up' ? ad.signUp(em, pw) : ad.signIn(em, pw)).then(function () {
          closeModal();
          toast(mode === 'up' ? 'اتعمل حسابك 🎉 بعتنالك رسالة تأكيد على إيميلك.' : 'أهلاً بيك تاني 👋');
        }).catch(function (e) { setMsg(errText(e), 'err'); }).then(function () { submit.disabled = false; });
      });
      card.appendChild(form);
      if (mode === 'in') {
        card.appendChild(h('button', {
          type: 'button', class: 'mauth-link', text: 'نسيت كلمة السر؟', onclick: function () {
            var em = email.value.trim().toLowerCase();
            if (!em) return setMsg(MSG['auth/missing-email'], 'err');
            ad.reset(em).then(function () { setMsg('لو الإيميل ده مسجّل عندنا هيوصله رابط لتغيير كلمة السر. شوف الـ Spam كمان.', 'ok'); }).catch(function (e) { setMsg(errText(e), 'err'); });
          }
        }));
      }
      if (DEMO) card.appendChild(h('div', { class: 'mauth-demo', text: 'وضع تجريبي: الحسابات هنا بتتحفظ على جهازك بس، ومش حقيقية.' }));
      return;
    }

    /* حساب مسجّل */
    card.appendChild(h('p', { style: 'margin:8px 0 2px;direction:ltr;text-align:left;font-family:Poppins,sans-serif;font-weight:600;word-break:break-all', text: user.email }));
    card.appendChild(h('p', { style: 'margin:0 0 8px' }, [h('span', { class: 'mauth-badge ' + (user.verified ? 'ok' : 'no'), text: user.verified ? '✓ الإيميل متأكّد' : 'الإيميل لسه متأكّدش' })]));
    if (!user.verified && !DEMO) {
      card.appendChild(h('button', { type: 'button', class: 'mauth-link', text: 'ابعتلي رسالة التأكيد تاني', onclick: function () { ad.resend().then(function () { setMsg('اتبعتت. شوف الإيميل والـ Spam.', 'ok'); }).catch(function (e) { setMsg(errText(e), 'err'); }); } }));
    }
    var box = h('div', { style: 'margin-top:6px' });
    stats().forEach(function (s) { box.appendChild(h('div', { class: 'mauth-stat' }, [h('span', { text: s[0] }), h('b', { text: String(s[1]) })])); });
    card.appendChild(box);
    card.appendChild(h('p', { style: 'font-size:13px;color:#B8ACE6;margin:8px 0 0', text: lastSync ? 'آخر حفظ: ' + lastSync.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : 'جاري حفظ تقدمك…' }));
    card.appendChild(msg);
    card.appendChild(h('button', {
      type: 'button', class: 'mauth-btn1', text: 'تسجيل الخروج', onclick: function () {
        sync().then(function () { clearLocal(); return ad.signOut(); }).then(function () { closeModal(); toast('اتسجّل خروجك. تقدمك محفوظ في حسابك، وهيرجعلك لما تسجّل دخول.'); });
      }
    }));
    card.appendChild(h('p', { style: 'font-size:12.5px;color:#B8ACE6;margin:6px 0 0', text: 'عند الخروج بيتمسح التقدم من الجهاز ده عشان خصوصيتك (لو الجهاز مشترك)، وهو محفوظ في حسابك.' }));
    var delBox = h('div', { style: 'display:none' });
    var dpw = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'كلمة السر' });
    delBox.appendChild(h('label', { text: 'اكتب كلمة السر عشان تأكد حذف الحساب نهائياً' }));
    delBox.appendChild(dpw);
    delBox.appendChild(h('button', {
      type: 'button', class: 'mauth-btn2 danger', text: 'أيوه، احذف حسابي وبياناتي', onclick: function () {
        if (!dpw.value) return setMsg(MSG['auth/missing-password'], 'err');
        ad.remove(dpw.value).then(function () { clearLocal(); closeModal(); toast('اتحذف حسابك وبياناتك.'); }).catch(function (e) { setMsg(errText(e), 'err'); });
      }
    }));
    card.appendChild(delBox);
    card.appendChild(h('button', { type: 'button', class: 'mauth-btn2 danger', text: 'حذف حسابي', onclick: function () { delBox.style.display = 'block'; } }));
  }

  function start() {
    document.head.appendChild(h('style', { text: CSS }));
    ov = h('div', { id: 'mauth-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'تسجيل الدخول' });
    card = h('div', { class: 'mauth-card' });
    ov.appendChild(card);
    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
    toastEl = h('div', { id: 'mauth-toast', role: 'status' });
    document.body.appendChild(ov); document.body.appendChild(toastEl);
    mountButtons();
    ad.onUser(function (u) {
      var was = user; user = u; labelBtns();
      if (ov.className === 'on') render();
      if (u && !was) sync().then(function (changed) { if (changed) toast('اتحمّل تقدمك من حسابك ✓', true); if (ov.className === 'on') render(); });
    });
  }

  window.MaestroAuth = { open: function () { if (ov) openModal(); }, sync: sync, isSignedIn: function () { return !!user; }, _t: { mg: mg, mergeKey: mergeKey, readLocal: readLocal, KEYS: KEYS, ad: ad } };

  function boot() { ad.init().then(start, function (e) { console.warn('auth disabled:', e); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
