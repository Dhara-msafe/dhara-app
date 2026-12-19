/*
 * Phone frame for the web app on laptops and desktops (19 Dec 2026).
 *
 * On a wide screen with a mouse, server.py does not start the app bundle on
 * the page itself. It loads this script instead, which draws a phone on the
 * page and runs the app inside it (an iframe at a phone's size, 390 x 844).
 * The app inside the phone sees a phone-sized screen, so every screen lays
 * out exactly as on a real phone. Real phones and tablets never get here:
 * the check in server.py (_PHONE_FRAME_HEAD) only frames mouse-driven screens.
 *
 * Plain script, no build step. "Open full width" (or ?full=1) turns the frame
 * off for this browser tab; ?phone=1 turns it back on.
 */
(function () {
  var W = 390;
  var H = 844;
  var BEZEL = 14;

  var css = [
    'html,body{margin:0;height:100%;overflow:hidden;background:#F6F1E7;}',
    '#root{display:none!important}',
    '.dpf-stage{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
    'background:radial-gradient(ellipse at 50% 35%,#FFFDF8 0%,#F6F1E7 55%,#EDE4D3 100%);}',
    '.dpf-scale{transform-origin:center center;display:flex;flex-direction:column;align-items:center;}',
    '.dpf-phone{position:relative;width:' + (W + BEZEL * 2) + 'px;height:' + (H + BEZEL * 2) + 'px;',
    'box-sizing:border-box;padding:' + BEZEL + 'px;border-radius:58px;background:#0B1D33;',
    'box-shadow:0 0 0 2px #24384F inset,0 30px 70px rgba(8,43,79,.28),0 8px 20px rgba(8,43,79,.18);}',
    '.dpf-screen{position:relative;width:' + W + 'px;height:' + H + 'px;border-radius:44px;overflow:hidden;background:#FFFDF8;}',
    '.dpf-screen iframe{display:block;width:100%;height:100%;border:0;background:#FFFDF8;}',
    '.dpf-btn{position:absolute;width:4px;border-radius:2px;background:#0B1D33;}',
    '.dpf-bar{display:flex;align-items:center;gap:14px;margin-top:18px;font-size:13px;color:#5B6B7E;}',
    '.dpf-bar b{color:#082B4F;font-weight:600;letter-spacing:.3px}',
    '.dpf-bar a{color:#082B4F;text-decoration:none;border:1px solid #CBBFA8;border-radius:999px;padding:5px 12px;background:#FFFDF8;cursor:pointer}',
    '.dpf-bar a:hover{background:#082B4F;color:#FFFDF8;border-color:#082B4F}',
  ].join('');

  function build() {
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    var stage = document.createElement('div');
    stage.className = 'dpf-stage';
    stage.setAttribute('data-testid', 'phone-frame');

    var scale = document.createElement('div');
    scale.className = 'dpf-scale';

    var phone = document.createElement('div');
    phone.className = 'dpf-phone';
    // Side buttons, for the look of a phone.
    [['left', 150, 34], ['left', 210, 62], ['left', 284, 62], ['right', 230, 96]].forEach(function (b) {
      var el = document.createElement('div');
      el.className = 'dpf-btn';
      el.style[b[0]] = '-3px';
      el.style.top = b[1] + 'px';
      el.style.height = b[2] + 'px';
      phone.appendChild(el);
    });

    var screen = document.createElement('div');
    screen.className = 'dpf-screen';
    var frame = document.createElement('iframe');
    frame.title = 'DHARA';
    frame.setAttribute('allow', 'geolocation; microphone; camera; clipboard-read; clipboard-write; fullscreen');
    frame.src = location.pathname + location.search + location.hash;
    screen.appendChild(frame);
    phone.appendChild(screen);

    var bar = document.createElement('div');
    bar.className = 'dpf-bar';
    var label = document.createElement('b');
    label.textContent = 'DHARA \u00b7 phone view';
    var reload = document.createElement('a');
    reload.textContent = 'Restart app';
    reload.onclick = function () { try { frame.contentWindow.location.reload(); } catch (e) { frame.src = frame.src; } };
    var full = document.createElement('a');
    full.textContent = 'Open full width';
    full.onclick = function () {
      try { sessionStorage.setItem('dhara.phoneFrame', 'off'); } catch (e) {}
      var here = currentInner() || location.pathname;
      location.href = here;
    };
    bar.appendChild(label);
    bar.appendChild(reload);
    bar.appendChild(full);

    scale.appendChild(phone);
    scale.appendChild(bar);
    stage.appendChild(scale);
    document.body.appendChild(stage);

    // Shrink the phone to fit short laptop screens; never grow it past 100%.
    function fit() {
      var needW = W + BEZEL * 2 + 40;
      var needH = H + BEZEL * 2 + 70;
      var s = Math.min(1, window.innerWidth / needW, window.innerHeight / needH);
      scale.style.transform = 'scale(' + s.toFixed(3) + ')';
    }
    fit();
    window.addEventListener('resize', fit);

    // Keep the address bar in step with the screen inside the phone, so a
    // refresh or a copied link opens the same screen.
    function currentInner() {
      try {
        var l = frame.contentWindow.location;
        return l.pathname + l.search + l.hash;
      } catch (e) { return null; }
    }
    var last = '';
    setInterval(function () {
      var inner = currentInner();
      if (!inner || inner === last || inner === 'blank') return;
      last = inner;
      var outer = location.pathname + location.search + location.hash;
      if (inner !== outer) {
        try { history.replaceState(null, '', inner); } catch (e) {}
      }
      try { if (frame.contentDocument && frame.contentDocument.title) document.title = frame.contentDocument.title; } catch (e) {}
    }, 400);
  }

  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build);
})();
