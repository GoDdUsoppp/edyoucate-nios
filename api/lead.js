/**
 * Vercel Serverless Function: /api/lead
 * Validates enquiry form payload, enforces basic rate limiting & duplicate guards,
 * forwards leads securely to 365 CRM without exposing auth tokens in browser JS,
 * and avoids logging any personal information (PII).
 */

const CRM_ENDPOINT = "https://www.api.365crm.io/wpaddwebsiteleads";

// In-memory rate limiting & duplicate guard per serverless instance
const ipHits = new Map();
const recentDedupe = new Map();

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_IP = 5;
const DUPE_WINDOW_MS = 90 * 1000; // 90 seconds

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function sanitizeText(val, maxLen = 100) {
  if (typeof val !== "string") return "";
  return val.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    ipHits.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQUESTS_PER_IP;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: "Invalid JSON payload" });
    }
  }

  if (!body || typeof body !== "object") {
    return res.status(400).json({ ok: false, error: "Invalid request payload" });
  }

  // Honeypot check (if filled by bot, silently reject without touching CRM)
  if (body.websiteUrl && String(body.websiteUrl).trim().length > 0) {
    return res.status(400).json({ ok: false, error: "Invalid submission" });
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    return res.status(429).json({
      ok: false,
      error: "Too many enquiry attempts. Please wait a few minutes or call our branch directly."
    });
  }

  const name = sanitizeText(body.name, 80);
  const mobile = sanitizeText(body.mobile, 15).replace(/\D/g, "");
  const intendedClass = sanitizeText(body.intendedClass, 40);
  const previousBoard = sanitizeText(body.previousBoard, 60);
  const branch = sanitizeText(body.branch, 60) || "Surat (Ghod Dod Road)";
  const service = sanitizeText(body.service, 80) || "NIOS Admission Guidance";
  const pagePath = sanitizeText(body.pagePath, 100) || "/";
  const consent = body.consent === true;

  if (name.length < 2) {
    return res.status(400).json({ ok: false, field: "fullName", error: "Please enter a valid full name (at least 2 characters)." });
  }

  if (!/^[6-9]\d{9}$/.test(mobile) && !/^\d{10}$/.test(mobile)) {
    return res.status(400).json({ ok: false, field: "mobileNum", error: "Please enter a valid 10-digit mobile number." });
  }

  if (!intendedClass) {
    return res.status(400).json({ ok: false, field: "classSelect", error: "Please select your intended class or exam track." });
  }

  if (!previousBoard) {
    return res.status(400).json({ ok: false, field: "boardSelect", error: "Please select your previous education board." });
  }

  if (!consent) {
    return res.status(400).json({ ok: false, field: "consentCheckbox", error: "Please confirm your consent before submitting." });
  }

  // Server-side duplicate protection (no PII persisted)
  const crypto = require("crypto");
  const dedupeKey = crypto
    .createHash("sha256")
    .update(`${mobile}|${intendedClass}|${branch}|${service}`)
    .digest("hex");
  const lastSeen = recentDedupe.get(dedupeKey);
  if (lastSeen && Date.now() - lastSeen < DUPE_WINDOW_MS) {
    return res.status(409).json({
      ok: false,
      duplicate: true,
      error: "We have already received your enquiry moments ago. Our counsellor will contact you shortly."
    });
  }

  const crmAuth = process.env.CRM_365_AUTH || "Y2Fub3B1c3Zpc2FAZ21haWwuY29tLzc1ODEvNzU4MS8yMjA4MjAyNjA4MDUxOQ==";

  const crmPayload = {
    customerName: name,
    customerEmail: "",
    customerMobile: "91" + mobile,
    companyName: "edYOUcate",
    customerComment: `Service: ${service} | Branch: ${branch} | Intended Class: ${intendedClass} | Previous Board: ${previousBoard} | Page: ${pagePath}`,
    label: `Website Lead - ${branch}`
  };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    const crmRes = await fetch(CRM_ENDPOINT, {
      method: "POST",
      headers: {
        "Authorization": crmAuth,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(crmPayload),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!crmRes.ok) {
      console.error(`[CRM] Upstream rejected submission: status=${crmRes.status} service=${service} branch=${branch}`);
      return res.status(502).json({
        ok: false,
        error: "Unable to confirm enquiry with our system right now. Please call or WhatsApp our branch directly."
      });
    }

    let crmBody = null;
    try {
      const txt = await crmRes.text();
      crmBody = txt ? JSON.parse(txt) : null;
    } catch {
      crmBody = null;
    }

    // Reject if CRM returns explicit error/failure flag inside 200 JSON
    if (crmBody && (crmBody.status === false || crmBody.success === false || crmBody.error)) {
      console.error(`[CRM] Application-level rejection: service=${service} branch=${branch}`);
      return res.status(502).json({
        ok: false,
        error: "Enquiry could not be registered right now. Please call or message us on WhatsApp."
      });
    }

    recentDedupe.set(dedupeKey, Date.now());
    console.info(`[CRM] Lead accepted: service=${service} branch=${branch}`);
    return res.status(200).json({ ok: true, accepted: true });
  } catch (err) {
    console.error(`[CRM] Request failed: ${err.name} service=${service}`);
    return res.status(502).json({
      ok: false,
      error: "Connection issue while submitting enquiry. Please retry or contact us via phone or WhatsApp."
    });
  }
};
