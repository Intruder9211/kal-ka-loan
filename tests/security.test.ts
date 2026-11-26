import test from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  sanitizeHtml,
  sanitizeFilename,
  isValidImageMagicBytes,
  isValidPdfMagicBytes,
  timingSafeEqualStr,
  checkRateLimit,
} from "../src/lib/security-utils.ts";
import {
  setOtp,
  getOtpRecord,
  incrementOtpAttempts,
  deleteOtp,
} from "../src/lib/otp-store.ts";

test("escapeHtml neutralizes XSS payloads", () => {
  const payload = `<script>alert("xss")</script>'&`;
  const escaped = escapeHtml(payload);
  assert.equal(escaped.includes("<script>"), false);
  assert.equal(escaped.includes("&lt;script&gt;"), true);
  assert.equal(escaped.includes("&quot;"), true);
  assert.equal(escaped.includes("&#39;"), true);
});

test("sanitizeHtml strips scripts, iframes, event handlers, and javascript: URIs", () => {
  const dirty = `
    <p onclick="alert(1)">Hello</p>
    <script>fetch('https://evil.com')</script>
    <iframe src="https://evil.com"></iframe>
    <a href="javascript:alert(2)">Click</a>
    <img src="x" onerror="alert(3)" />
  `;
  const clean = sanitizeHtml(dirty);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/<iframe/i.test(clean), false);
  assert.equal(/onclick=/i.test(clean), false);
  assert.equal(/onerror=/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.equal(clean.includes("Hello"), true);
});

test("sanitizeFilename prevents path traversal", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFilename("..\\..\\secret\\file.pdf"), "file.pdf");
  assert.equal(sanitizeFilename("my file<script>.pdf"), "my_file_script_.pdf");
});

test("isValidImageMagicBytes accepts PNG/JPEG/WEBP and rejects SVG/HTML spoofing", () => {
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const validWebp = Buffer.from("RIFF1234WEBP", "ascii");
  const fakeSvg = Buffer.from('<svg onload="alert(1)"></svg>', "utf8");
  const fakeHtml = Buffer.from("<html><body>bad</body></html>", "utf8");

  assert.equal(isValidImageMagicBytes(validPng), "png");
  assert.equal(isValidImageMagicBytes(validJpeg), "jpeg");
  assert.equal(isValidImageMagicBytes(validWebp), "webp");
  assert.equal(isValidImageMagicBytes(fakeSvg), null);
  assert.equal(isValidImageMagicBytes(fakeHtml), null);
});

test("isValidPdfMagicBytes accepts PDF and rejects executable/HTML spoofing", () => {
  const validPdf = Buffer.from("%PDF-1.7\n...", "ascii");
  const fakePdf = Buffer.from("<html><script>alert(1)</script></html>", "utf8");

  assert.equal(isValidPdfMagicBytes(validPdf), true);
  assert.equal(isValidPdfMagicBytes(fakePdf), false);
});

test("timingSafeEqualStr accurately compares strings", () => {
  assert.equal(timingSafeEqualStr("secret123", "secret123"), true);
  assert.equal(timingSafeEqualStr("secret123", "secret124"), false);
  assert.equal(timingSafeEqualStr("secret123", "short"), false);
});

test("checkRateLimit enforces request limits", async () => {
  const key = `test-rl-${Date.now()}`;
  const r1 = await checkRateLimit(key, 2, 60);
  const r2 = await checkRateLimit(key, 2, 60);
  const r3 = await checkRateLimit(key, 2, 60);

  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
});

test("OTP store tracks attempts and deletes cleanly", async () => {
  const phone = "9876543210";
  await setOtp(phone, "4321");
  const rec1 = await getOtpRecord(phone);
  assert.deepEqual(rec1, { otp: "4321", attempts: 0 });

  const a1 = await incrementOtpAttempts(phone);
  assert.equal(a1, 1);

  await deleteOtp(phone);
  const rec2 = await getOtpRecord(phone);
  assert.equal(rec2, null);
});
