// Self-check for lib/rich-text.ts sanitizer. Run: npm run test:rich-text
import assert from "node:assert/strict";
import { sanitizeRichText } from "../lib/rich-text.ts";

// The app sanitizes on save and again on render.
const twice = (html) => sanitizeRichText(sanitizeRichText(html));
const inert = (html) => {
  const out = twice(html);
  assert.ok(!/<(?!\/?(strong|em|u|s|br|p|div|a)[\s>])/i.test(out), `live tag survived: ${html} -> ${out}`);
  assert.ok(!/<a [^>]*href="(?!https?:|mailto:|tel:|\/[^/])/i.test(out), `unsafe href survived: ${out}`);
  return out;
};

assert.equal(inert("hi <img src=x onerror=alert(1)//"), "hi &lt;img src=x onerror=alert(1)//");
inert("<scr<script>ipt>alert(1)</script>");
inert("<scr<scr<script>ipt>ipt>alert(1)");
inert('<a href="javascript:alert(1)">x</a>');
inert('<a href="//evil.example">x</a>');
inert("<svg><script>alert(1)</script></svg>");
inert('<p onclick="alert(1)">x</p>');
inert("<<img src=x onerror=alert(1)>>");
inert("<div><img src=x onerror=alert(1) </div>");

// Normal editor output is kept.
assert.equal(twice("<b>Bold</b> &amp; <i>it</i><br>A &lt; B"), "<strong>Bold</strong> &amp; <em>it</em><br>A &lt; B");
assert.equal(twice('<a href="https://bbkowloon.com/x?a=1&amp;b=2">l</a>'), '<a href="https://bbkowloon.com/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">l</a>');
assert.equal(twice('<a href="/projects">p</a>'), '<a href="/projects">p</a>');
assert.equal(twice("3 > 2 and 1 < 2"), "3 &gt; 2 and 1 &lt; 2");

console.log("rich-text: all checks passed");
