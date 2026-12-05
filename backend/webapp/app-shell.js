/*
 * Phone-browser fixes for the web preview (6 Dec 2026). Loaded on every page
 * by server.py. Plain script, no build step.
 *
 * When the on-screen keyboard opens, a phone browser does not shrink the page;
 * it slides the page up instead. That pushed the header off the top and left
 * the bottom tab bar floating above the keyboard. This script:
 *   1. marks <html> with "dhara-kb" while the keyboard is open (the style
 *      next to the script tag hides the tab bar for that time), and
 *   2. makes the app exactly as tall as the visible area, so the header stays
 *      at the top and the typing bar sits right on the keyboard.
 */
(function () {
  var vv = window.visualViewport;
  var doc = document.documentElement;
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var fullHeight = vv ? vv.height : window.innerHeight;

  function typing() {
    var el = document.activeElement;
    if (!el) return false;
    var tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag !== 'INPUT') return el.isContentEditable === true;
    var type = (el.getAttribute('type') || 'text').toLowerCase();
    return ['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color'].indexOf(type) === -1;
  }

  function apply() {
    var open = false;
    var height = 0;
    if (vv) {
      if (vv.height > fullHeight) fullHeight = vv.height;
      open = fullHeight - vv.height > 120;
      height = vv.height;
    }
    // Touch phones only: a focused text box means the keyboard is up, even on
    // a browser that does not report the smaller visible area.
    var hideBar = open || (coarse && typing());
    doc.classList.toggle('dhara-kb', hideBar);
    var root = document.getElementById('root');
    if (root) root.style.height = open ? height + 'px' : '';
    if (open && (window.scrollY || (vv && vv.offsetTop))) window.scrollTo(0, 0);
  }

  function later() { apply(); setTimeout(apply, 60); setTimeout(apply, 320); }

  if (vv) {
    vv.addEventListener('resize', later);
    vv.addEventListener('scroll', apply);
  }
  window.addEventListener('orientationchange', function () {
    fullHeight = 0;
    setTimeout(function () { fullHeight = vv ? vv.height : window.innerHeight; later(); }, 400);
  });
  document.addEventListener('focusin', later);
  document.addEventListener('focusout', later);
})();
