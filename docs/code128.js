/* Code 128 (code set B) as SVG, made in the page: no library, no service.
   Used by the admin page to print field-kit codes. Set B covers every
   character a kit code can hold (A-Z, 2-9 and "-").

   Each symbol is six widths (bar, space, bar, space, bar, space), eleven
   modules in all; the stop symbol has a seventh bar and is thirteen. The
   check value is (104 + sum of value x position) mod 103. */
(function (root) {
  "use strict";
  var P = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
    "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
    "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
    "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
    "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
    "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
    "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
    "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
    "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
    "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
    "114131","311141","411131","211412","211214","211232","2331112"];
  var START_B = 104, STOP = 106;

  function values(text) {
    var v = [START_B], sum = START_B;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 32 || c > 126) throw new Error("Code 128 B cannot hold character " + c);
      v.push(c - 32);
      sum += (c - 32) * (i + 1);
    }
    v.push(sum % 103, STOP);
    return v;
  }
  /* "1" for a dark module, "0" for a light one, without quiet zones. */
  function modules(text) {
    var out = "";
    values(text).forEach(function (val) {
      var w = P[val];
      for (var i = 0; i < w.length; i++) out += (i % 2 ? "0" : "1").repeat(+w[i]);
    });
    return out;
  }
  /* An SVG string. `h` is the bar height in modules; 10-module quiet zones
     each side, as the standard asks. It scales to whatever width CSS gives
     it, and crispEdges keeps each bar sharp when printed. */
  function svg(text, h) {
    var m = modules(text), q = 10, W = m.length + 2 * q, H = h || 40, d = "", x = 0;
    while (x < m.length) {
      if (m[x] === "1") { var s = x; while (m[x] === "1") x++; d += "M" + (s + q) + " 0h" + (x - s) + "v" + H + "h-" + (x - s) + "z"; }
      else x++;
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + " " + H +
      '" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ' +
      text.replace(/[^A-Z0-9-]/gi, "") + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  root.Code128 = { values: values, modules: modules, svg: svg, patterns: P };
})(typeof window !== "undefined" ? window : globalThis);
