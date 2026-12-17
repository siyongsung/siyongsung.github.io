// Small enhancements. The page works without this file.

// 1. "Watch the flight": play the video in a dialog on this page.
//    Without JavaScript, or inside an embedded preview, the button is a plain link to YouTube.
(function () {
  var dialog = document.querySelector("dialog.video");
  var links = document.querySelectorAll("a[data-video]");
  var embedded = window.self !== window.top;
  if (!dialog || !dialog.showModal || embedded) return;
  var frame = dialog.querySelector(".video__frame");

  function close() {
    frame.innerHTML = ""; // stops playback
    if (dialog.open) dialog.close();
  }

  links.forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var id = a.getAttribute("data-video");
      frame.innerHTML =
        '<iframe src="https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0" ' +
        'title="Flight at 12.8 m/s without and with preview" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
      dialog.showModal();
    });
  });
  dialog.querySelector("[data-close]").addEventListener("click", close);
  dialog.addEventListener("close", function () { frame.innerHTML = ""; });
  dialog.addEventListener("click", function (e) { if (e.target === dialog) close(); });
})();

// 2. The two comparison bars draw themselves once, when they first come into view.
//    They are full length by default, so nothing is hidden if this does not run.
(function () {
  var el = document.querySelector("[data-reveal]");
  if (!el || !("IntersectionObserver" in window)) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { el.classList.add("is-in"); io.disconnect(); }
    });
  }, { threshold: 0.5 });
  io.observe(el);
})();

// 3. Figures: clicking one shows it enlarged in a dialog on this page.
//    Clicking again, the Close button or the Esc key closes it. The page itself never changes.
(function () {
  var links = document.querySelectorAll("a.plate[href]");
  if (!links.length || !window.HTMLDialogElement) return;
  var dialog = document.createElement("dialog");
  dialog.className = "zoom";
  dialog.setAttribute("aria-label", "Enlarged figure");
  dialog.innerHTML =
    '<div class="zoom__bar"><button type="button" data-close>Close</button></div>' +
    '<div class="zoom__body"><img alt=""></div>';
  document.body.appendChild(dialog);
  var big = dialog.querySelector("img");

  links.forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var small = a.querySelector("img");
      big.src = a.getAttribute("href");
      big.alt = small ? small.alt : "";
      dialog.showModal();
    });
  });
  dialog.addEventListener("click", function () { dialog.close(); });
})();
