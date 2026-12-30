/**
 * Vercel Serverless Function: /api/lead
 * Validates enquiry form payload, enforces rate limiting & duplicate guards,
 * forwards leads securely to 365 CRM using process.env.CRM_365_AUTH only,
 * supports non-JS HTML POST fallback, and never logs personal information (PII).
 */

const crypto = require("crypto");

const CRM_ENDPOINT = "https://www.api.365crm.io/wpaddwebsiteleads";

// In-memory rate limiting & duplicate guard per serverless instance
const ipHits = new Map();
const recentDedupe = new Map();

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_IP = 5;
const DUPE_WINDOW_MS = 90 * 1000; // 90 seconds

function getClientIp(req) {
  const xff = req.headers && req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || "unknown";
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

function parseBody(req) {
  let body = req.body;
  if (typeof body === "string") {
    const ct = String((req.headers && req.headers["content-type"]) || "").toLowerCase();
    if (ct.includes("application/x-www-form-urlencoded")) {
      return Object.fromEntries(new URLSearchParams(body));
    }
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === "object" ? body : null;
}

function prefersHtmlResponse(req) {
  const accept = String((req.headers && req.headers.accept) || "").toLowerCase();
  const ct = String((req.headers && req.headers["content-type"]) || "").toLowerCase();
  return !accept.includes("application/json") && ct.includes("application/x-www-form-urlencoded");
}

function renderFallbackHtml(title, heading, message, isSuccess) {
  const accent = isSuccess ? "#10b981" : "#d32f2f";
  return `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${title} | edYOUcate</title>
  <style>
    body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px}
    .card{max-width:480px;width:100%;background:#fff;color:#0f172a;border-radius:16px;padding:28px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
    .badge{display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;color:#fff;background:${accent};margin-bottom:14px}
    h1{font-size:22px;margin:0 0 10px}
    p{font-size:14px;line-height:1.6;color:#475569;margin:0 0 18px}
    .actions{display:flex;flex-wrap:wrap;gap:10px}
    a{display:inline-block;padding:10px 16px;border-radius:999px;font-size:13px;font-weight:700;text-decoration:none}
    .primary{background:#d32f2f;color:#fff}
    .secondary{background:#e2e8f0;color:#0f172a}
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">${isSuccess ? "Enquiry Confirmed" : "Submission Issue"}</span>
    <h1>${heading}</h1>
    <p>${message}</p>
    <div class="actions">
      <a class="primary" href="tel:+918866230077">Call Surat Office</a>
      <a class="secondary" href="/">Back to Home</a>
    </div>
  </main>
</body>
</html>`;
}

function sendError(req, res, status, payload) {
  if (prefersHtmlResponse(req)) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(status).send(renderFallbackHtml("Enquiry Status", "Could Not Submit Enquiry", payload.error, false));
  }
  return res.status(status).json(payload);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const body = parseBody(req);
  if (!body) {
    return sendError(req, res, 400, { ok: false, error: "Invalid request payload" });
  }

  // Honeypot check (if filled by bot, silently reject without touching CRM)
  if (body.websiteUrl && String(body.websiteUrl).trim().length > 0) {
    return sendError(req, res, 400, { ok: false, error: "Invalid submission" });
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    return sendError(req, res, 429, {
      ok: false,
      error: "Too many enquiry attempts. Please wait a few minutes or call our branch directly."
    });
  }

  const name = sanitizeText(body.name || body.fullName, 80);
  const mobile = sanitizeText(body.mobile || body.mobileNum, 15).replace(/\D/g, "");
  const intendedClass = sanitizeText(body.intendedClass, 40);
  const previousBoard = sanitizeText(body.previousBoard, 60);
  const branch = sanitizeText(body.branch, 60) || "Surat (Ghod Dod Road)";
  const service = sanitizeText(body.service, 80) || "NIOS Admission Guidance";
  const pagePath = (sanitizeText(body.pagePath, 100).split("?")[0]) || "/";
  const consent = body.consent === true || body.consent === "on" || body.consent === "true";

  if (name.length < 2) {
    return sendError(req, res, 400, { ok: false, field: "fullName", error: "Please enter a valid full name (at least 2 characters)." });
  }

  if (!/^\d{10}$/.test(mobile)) {
    return sendError(req, res, 400, { ok: false, field: "mobileNum", error: "Please enter a valid 10-digit mobile number." });
  }

  if (!intendedClass) {
    return sendError(req, res, 400, { ok: false, field: "classSelect", error: "Please select your intended class or exam track." });
  }

  if (!previousBoard) {
    return sendError(req, res, 400, { ok: false, field: "boardSelect", error: "Please select your previous education board." });
  }

  if (!consent) {
    return sendError(req, res, 400, { ok: false, field: "consentCheckbox", error: "Please confirm your consent before submitting." });
  }

  // Server-side duplicate protection (no PII persisted)
  const dedupeKey = crypto
    .createHash("sha256")
    .update(`${mobile}|${intendedClass}|${branch}|${service}`)
    .digest("hex");
  const lastSeen = recentDedupe.get(dedupeKey);
  if (lastSeen && Date.now() - lastSeen < DUPE_WINDOW_MS) {
    return sendError(req, res, 409, {
      ok: false,
      duplicate: true,
      error: "We have already received your enquiry moments ago. Our counsellor will contact you shortly."
    });
  }

  const crmAuth = process.env.CRM_365_AUTH;
  if (!crmAuth) {
    console.error(`[CRM] Configuration error: CRM_365_AUTH not set service=${service} branch=${branch}`);
    return sendError(req, res, 503, {
      ok: false,
      error: "Enquiry service is temporarily unavailable. Please call or WhatsApp our branch directly."
    });
  }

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
      return sendError(req, res, 502, {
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

    if (crmBody && (crmBody.status === false || crmBody.success === false || crmBody.error)) {
      console.error(`[CRM] Application-level rejection: service=${service} branch=${branch}`);
      return sendError(req, res, 502, {
        ok: false,
        error: "Enquiry could not be registered right now. Please call or message us on WhatsApp."
      });
    }

    recentDedupe.set(dedupeKey, Date.now());
    console.info(`[CRM] Lead accepted: service=${service} branch=${branch}`);

    if (prefersHtmlResponse(req)) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(
        renderFallbackHtml(
          "Enquiry Confirmed",
          "Thank you! Your enquiry has been registered.",
          "Our counsellor will reach out during working hours (Monday to Saturday, 10:30 AM to 6:00 PM).",
          true
        )
      );
    }

    return res.status(200).json({ ok: true, accepted: true });
  } catch (err) {
    console.error(`[CRM] Request failed: ${err.name} service=${service}`);
    return sendError(req, res, 502, {
      ok: false,
      error: "Connection issue while submitting enquiry. Please retry or contact us via phone or WhatsApp."
    });
  }
};
