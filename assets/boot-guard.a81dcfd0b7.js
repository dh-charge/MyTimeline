/* Startup guard, kept to old-style JavaScript so it runs even where the app itself can't: if the app doesn't start, say why and what to do. */
(function () {
  var errs = [];
  window.addEventListener('error', function (e) {
    var where = e.filename ? ' (line ' + e.lineno + ')' : '';
    errs.push((e.message || (e.target && e.target.tagName ? 'a ' + e.target.tagName.toLowerCase() + ' failed to load' : 'unknown error')) + where);
  }, true);
  window.MT_BOOTERRS = errs;
  function check() {
    if (window.MT || document.getElementById('bootfail')) return;
    var ua = navigator.userAgent, esc = function (t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); };
    var web = /^https?:$/.test(location.protocol);
    var viewer = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|GSA\/|; wv\)|Outlook|Teams|OneDrive|MSOffice/i.test(ua);
    var old = !window.fetch || !window.Promise || !window.indexedDB || !window.IntersectionObserver;
    var d = document.createElement('div');
    d.id = 'bootfail';
    d.setAttribute('style', 'position:fixed;inset:0;z-index:99999;background:#f1f4f9;color:#111827;font:15px/1.5 system-ui,sans-serif;padding:40px 20px;overflow:auto');
    d.innerHTML = '<div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #d1d5db;border-radius:12px;padding:20px 24px">'
      + '<h2 style="margin-top:0">MyTimeline couldn\'t start here</h2>'
      + (viewer ? '<p>It looks like this was opened inside an app\'s built-in viewer (an email, chat or cloud-drive preview). Those block what MyTimeline needs.</p>'
        : old ? '<p>This browser is too old for MyTimeline.</p>'
        : (web ? '<p>Something on this page didn\'t load or run.</p>' : '<p>Something on this page didn\'t run. This usually happens when the file is opened in a <b>preview</b> (an email, chat app, OneDrive, Google Drive or Teams) rather than a full browser, or when the file only partly downloaded.</p>'))
      + (web ? '<p><b>What to do:</b></p><ol style="padding-left:20px"><li><b>Reload</b> the page (it may not have finished downloading).</li><li>Open it in an up-to-date <b>Chrome</b>, <b>Edge</b> or <b>Safari</b>, not inside another app\'s viewer.</li></ol>' : '<p><b>What to do:</b></p><ol style="padding-left:20px"><li><b>Download</b> the file MyTimeline.html to the computer (wait for the download to finish; it\'s about 17&nbsp;MB).</li>'
      + '<li>Open it in an up-to-date <b>Chrome</b> or <b>Edge</b>: right-click the file → <b>Open with</b> → Chrome or Edge.</li>'
      + '<li>The map and everything else should then appear. The built-in map works with no internet and no Google key.</li></ol>')
      + '<details style="margin-top:10px;color:#6b7280;font-size:13px"><summary>Technical details</summary><div style="word-break:break-word">'
      + (errs.length ? esc(errs.slice(0, 5).join(' · ')) : 'No error was reported; the scripts may have been blocked.') + '<br>' + esc(ua) + '</div></details></div>';
    document.body.appendChild(d);
  }
  window.addEventListener('load', function () { setTimeout(check, 1200); });
})();
