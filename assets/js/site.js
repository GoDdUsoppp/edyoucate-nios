/**
 * edYOUcate Main Site Script
 * Handles Consent Mode v2, analytics events (no PII), accessible CRM form submission,
 * YouTube click-to-play facade, navigation, FAQs, deferred Vanta/VanillaTilt, and blog sync.
 */
(function () {
  "use strict";

  const CONSENT_KEY = "edyoucate_consent_v1";
  const SUBMIT_LOCK_KEY = "edyoucate_last_submit_v1";

  // --- 1. Consent Mode v2 & Granular Analytics / Marketing Preferences ---
  function getStoredConsent() {
    try {
      const raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return null;
      if (raw === "accepted") return { analytics: true, marketing: true };
      if (raw === "rejected") return { analytics: false, marketing: false };
      const parsed = JSON.parse(raw);
      return {
        analytics: Boolean(parsed && parsed.analytics),
        marketing: Boolean(parsed && parsed.marketing)
      };
    } catch {
      return null;
    }
  }

  function clearNonEssentialCookies() {
    const namesToClear = ["_ga", "_ga_KL6Z62VFJ0", "_gid", "_gat", "_clck", "_clsk", "_fbp", "_fbc"];
    try {
      document.cookie.split(";").forEach((pair) => {
        const name = pair.split("=")[0].trim();
        if (name && (namesToClear.includes(name) || name.startsWith("_ga_"))) {
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.edyoucate.in`;
        }
      });
    } catch {}
  }

  function applyConsent(choice) {
    const prefs =
      typeof choice === "object" && choice !== null
        ? { analytics: Boolean(choice.analytics), marketing: Boolean(choice.marketing), updatedAt: Date.now() }
        : choice === "accepted"
          ? { analytics: true, marketing: true, updatedAt: Date.now() }
          : { analytics: false, marketing: false, updatedAt: Date.now() };

    window.__edyoucateConsent = { analytics: prefs.analytics, marketing: prefs.marketing };
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(prefs));
    } catch {}

    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        ad_storage: prefs.marketing ? "granted" : "denied",
        ad_user_data: prefs.marketing ? "granted" : "denied",
        ad_personalization: prefs.marketing ? "granted" : "denied",
        analytics_storage: prefs.analytics ? "granted" : "denied"
      });
    }

    if (!prefs.analytics && typeof window.clarity === "function") {
      window.clarity("consent", false);
    }

    if (!prefs.marketing && typeof window.fbq === "function") {
      window.fbq("consent", "revoke");
    }

    if (!prefs.analytics || !prefs.marketing) {
      clearNonEssentialCookies();
    }

    if (typeof window.__loadEdyoucateTrackers === "function") {
      window.__loadEdyoucateTrackers(prefs);
    }
  }

  function initConsentBanner() {
    const stored = getStoredConsent();

    const banner = document.getElementById("cookieConsentBanner");
    const acceptBtn = document.getElementById("consentAcceptBtn");
    const saveBtn = document.getElementById("consentSaveBtn");
    const essentialBtn = document.getElementById("consentEssentialBtn");
    const analyticsToggle = document.getElementById("consentAnalyticsToggle");
    const marketingToggle = document.getElementById("consentMarketingToggle");

    function syncCheckboxes() {
      const current = getStoredConsent() || { analytics: false, marketing: false };
      if (analyticsToggle) analyticsToggle.checked = Boolean(current.analytics);
      if (marketingToggle) marketingToggle.checked = Boolean(current.marketing);
    }

    function showBanner() {
      syncCheckboxes();
      if (banner) {
        banner.classList.remove("hidden");
      }
    }

    function hideBanner() {
      if (banner) {
        banner.classList.add("hidden");
      }
    }

    if (!stored) {
      showBanner();
    }

    if (acceptBtn) {
      acceptBtn.addEventListener("click", () => {
        applyConsent({ analytics: true, marketing: true });
        hideBanner();
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener("click", () => {
        applyConsent({
          analytics: Boolean(analyticsToggle?.checked),
          marketing: Boolean(marketingToggle?.checked)
        });
        hideBanner();
      });
    }

    if (essentialBtn) {
      essentialBtn.addEventListener("click", () => {
        applyConsent({ analytics: false, marketing: false });
        hideBanner();
      });
    }

    document.querySelectorAll("[data-open-consent]").forEach((btn) => {
      btn.addEventListener("click", showBanner);
    });
  }

  function trackEvent(eventName, params = {}) {
    if (typeof window.gtag === "function") {
      window.gtag("event", eventName, params);
    }
  }

  function initAnalyticsTracking() {
    const serviceName = document.body?.dataset?.serviceName;
    if (serviceName) {
      trackEvent("view_service", {
        service_name: serviceName,
        page_path: window.location.pathname
      });
    }

    document.addEventListener("click", (e) => {
      const link = e.target.closest("a");
      if (!link) return;

      const href = link.getAttribute("href") || "";
      if (href.startsWith("tel:")) {
        const branch = href.includes("30088") ? "Kamrej" : "Surat";
        trackEvent("click_to_call", {
          branch,
          link_location: link.dataset.location || "page"
        });
      } else if (href.includes("wa.me/") || href.includes("whatsapp.com/")) {
        const branch = href.includes("30088") ? "Kamrej" : (href.includes("channel") ? "Channel" : "Surat");
        trackEvent("whatsapp_click", {
          branch,
          link_location: link.dataset.location || "page"
        });
      } else if (link.dataset.track === "book_counselling") {
        trackEvent("book_counselling", {
          cta_label: (link.textContent || "").trim().slice(0, 50),
          page_path: window.location.pathname
        });
      }
    });
  }

  // --- 2. Navigation & Mobile Menu ---
  function initNavigation() {
    const navbar = document.getElementById("navbar");
    const mobileBtn = document.getElementById("mobileMenuBtn");
    const mobileMenu = document.getElementById("mobileMenu");

    if (mobileBtn && mobileMenu) {
      mobileBtn.setAttribute("aria-expanded", "false");
      mobileBtn.addEventListener("click", () => {
        const isHidden = mobileMenu.classList.toggle("hidden");
        mobileBtn.setAttribute("aria-expanded", String(!isHidden));
      });

      document.querySelectorAll(".mobile-link").forEach((link) => {
        link.addEventListener("click", () => {
          mobileMenu.classList.add("hidden");
          mobileBtn.setAttribute("aria-expanded", "false");
        });
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !mobileMenu.classList.contains("hidden")) {
          mobileMenu.classList.add("hidden");
          mobileBtn.setAttribute("aria-expanded", "false");
        }
      });
    }

    if (navbar) {
      let lastScrollY = window.scrollY;
      let ticking = false;

      function updateNavbar() {
        const currentScrollY = window.scrollY;
        if (mobileMenu && !mobileMenu.classList.contains("hidden") && currentScrollY > lastScrollY) {
          mobileMenu.classList.add("hidden");
          if (mobileBtn) mobileBtn.setAttribute("aria-expanded", "false");
        }
        if (currentScrollY > 80 && currentScrollY > lastScrollY) {
          navbar.classList.add("-translate-y-full");
        } else {
          navbar.classList.remove("-translate-y-full");
        }
        lastScrollY = currentScrollY;
        ticking = false;
      }

      window.addEventListener(
        "scroll",
        () => {
          if (!ticking) {
            window.requestAnimationFrame(updateNavbar);
            ticking = true;
          }
        },
        { passive: true }
      );

      window.addEventListener("resize", () => {
        if (window.scrollY <= 80) {
          navbar.classList.remove("-translate-y-full");
        }
      });
    }
  }

  // --- 3. Reveal Observer ---
  function initReveal() {
    const revealElements = document.querySelectorAll(".reveal");
    if (!revealElements.length) return;

    if (!("IntersectionObserver" in window)) {
      revealElements.forEach((el) => el.classList.add("active"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("active");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -20px 0px" }
    );

    revealElements.forEach((el) => observer.observe(el));
  }

  // --- 4. Marquee Clone ---
  function initMarquee() {
    const track = document.getElementById("niosMarqueeTrack");
    const group = track?.querySelector(".marquee-group");
    if (track && group) {
      const clone = group.cloneNode(true);
      clone.setAttribute("aria-hidden", "true");
      track.appendChild(clone);
      track.style.gap = "25px";
    }

    const reviewsTrack = document.getElementById("reviewsTrack");
    const reviewsGroup = document.getElementById("reviewsContainer");
    if (reviewsTrack && reviewsGroup && reviewsTrack.children.length === 1) {
      const reviewsClone = reviewsGroup.cloneNode(true);
      reviewsClone.removeAttribute("id");
      reviewsClone.setAttribute("aria-hidden", "true");
      reviewsTrack.appendChild(reviewsClone);
    }
  }

  // --- 5. YouTube Click-to-Play Facade ---
  function initYouTubeFacades() {
    document.querySelectorAll("[data-youtube-facade]").forEach((container) => {
      const btn = container.querySelector("button[data-youtube-id]");
      if (!btn) return;

      btn.addEventListener("click", () => {
        const videoId = btn.dataset.youtubeId;
        const title = btn.dataset.videoTitle || "NIOS Admission Overview Video";
        if (!videoId) return;

        const iframe = document.createElement("iframe");
        iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0&autoplay=1&playsinline=1`;
        iframe.title = title;
        iframe.className = "w-full h-[260px] md:h-[420px] border-0 block";
        iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        iframe.allowFullscreen = true;

        container.innerHTML = "";
        container.appendChild(iframe);
      });
    });
  }

  // --- 6. FAQ Accordion ---
  window.toggleFAQ = function toggleFAQ(button) {
    const item = button.parentElement;
    const answer = item.querySelector(".faq-answer");
    const icon = button.querySelector("i");
    const allItems = document.querySelectorAll(".faq-item");

    allItems.forEach((faq) => {
      if (faq !== item) {
        const otherBtn = faq.querySelector(".faq-btn");
        const otherAnswer = faq.querySelector(".faq-answer");
        const otherIcon = faq.querySelector("i");
        if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
        if (otherAnswer) {
          otherAnswer.classList.remove("max-h-[500px]", "opacity-100");
          otherAnswer.classList.add("max-h-0", "opacity-0");
        }
        if (otherIcon) otherIcon.classList.remove("rotate-180");
      }
    });

    if (answer && answer.classList.contains("max-h-0")) {
      answer.classList.remove("max-h-0", "opacity-0");
      answer.classList.add("max-h-[500px]", "opacity-100");
      button.setAttribute("aria-expanded", "true");
      if (icon) icon.classList.add("rotate-180");
    } else if (answer) {
      answer.classList.remove("max-h-[500px]", "opacity-100");
      answer.classList.add("max-h-0", "opacity-0");
      button.setAttribute("aria-expanded", "false");
      if (icon) icon.classList.remove("rotate-180");
    }
  };

  // --- 7. Subject & Stream Explorer ---
  function initStreamExplorer() {
    const std10Btn = document.getElementById("std10Btn");
    const std12Btn = document.getElementById("std12Btn");
    const streamOptions = document.getElementById("streamOptions");
    const subjectTitle = document.getElementById("subjectTitle");
    const subjectSubtitle = document.getElementById("subjectSubtitle");
    const subjectGrid = document.getElementById("subjectGrid");
    const subjectIcon = document.getElementById("subjectIcon");

    if (!std10Btn || !std12Btn || !subjectGrid) return;

    const data = {
      std10: {
        title: "Std 10 Subjects (Secondary)",
        subtitle: "Minimum 5 subjects required (at least 1 and at most 2 languages).",
        icon: "fa-book-open",
        color: "bg-brand-red",
        subjects: [
          "English",
          "Hindi / Gujarati",
          "Mathematics",
          "Science & Technology",
          "Social Science",
          "Data Entry Operations"
        ]
      },
      science: {
        title: "Std 12 Science Stream",
        subtitle: "Suitable for learners planning Engineering, Medical or Science degrees (check eligibility rules).",
        icon: "fa-flask",
        color: "bg-blue-500",
        subjects: [
          "Physics",
          "Chemistry",
          "Biology",
          "Mathematics",
          "Computer Science",
          "English"
        ]
      },
      commerce: {
        title: "Std 12 Commerce Stream",
        subtitle: "Core subjects for Accountancy, Business, Economics and Management pathways.",
        icon: "fa-chart-line",
        color: "bg-amber-500",
        subjects: [
          "Accountancy",
          "Business Studies",
          "Economics",
          "Data Entry Operations",
          "English"
        ]
      },
      arts: {
        title: "Std 12 Arts / Humanities Stream",
        subtitle: "Flexible humanities subjects aligned with university and competitive pathways.",
        icon: "fa-book",
        color: "bg-rose-500",
        subjects: [
          "History",
          "Geography",
          "Political Science",
          "Sociology",
          "Psychology",
          "Hindi / Gujarati"
        ]
      }
    };

    function renderSubjects(key) {
      const section = data[key];
      if (!section) return;
      subjectTitle.textContent = section.title;
      subjectSubtitle.textContent = section.subtitle;
      subjectIcon.className = `w-14 h-14 md:w-16 md:h-16 rounded-full flex items-center justify-center text-2xl md:text-3xl text-white transition-all duration-500 ${section.color}`;
      subjectIcon.innerHTML = `<i class="fa-solid ${section.icon}" aria-hidden="true"></i>`;
      subjectGrid.innerHTML = section.subjects
        .map(
          (subject) => `
          <div class="bg-white/10 border border-white/10 rounded-xl md:rounded-2xl p-3 md:p-4 text-center text-xs md:text-base font-semibold">
            ${subject}
          </div>`
        )
        .join("");
    }

    function setMainButton(activeBtn, inactiveBtn) {
      activeBtn.style.backgroundColor = "#ffffff";
      activeBtn.style.color = "#0f172a";
      inactiveBtn.style.backgroundColor = "rgba(255,255,255,0.10)";
      inactiveBtn.style.color = "#ffffff";
    }

    function resetStreamButtons() {
      document.querySelectorAll(".stream-btn").forEach((b) => {
        b.style.backgroundColor = "rgba(255,255,255,0.10)";
        b.style.color = "#ffffff";
      });
    }

    renderSubjects("std10");

    std10Btn.addEventListener("click", () => {
      renderSubjects("std10");
      if (streamOptions) {
        streamOptions.style.maxWidth = "0px";
        streamOptions.style.opacity = "0";
      }
      setMainButton(std10Btn, std12Btn);
      resetStreamButtons();
      trackEvent("view_service", { service_name: "Std 10 Subjects" });
    });

    std12Btn.addEventListener("click", () => {
      if (streamOptions) {
        streamOptions.style.maxWidth = "500px";
        streamOptions.style.opacity = "1";
      }
      setMainButton(std12Btn, std10Btn);
    });

    document.querySelectorAll(".stream-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        resetStreamButtons();
        if (btn.dataset.stream === "science") btn.style.backgroundColor = "#3b82f6";
        else if (btn.dataset.stream === "commerce") btn.style.backgroundColor = "#f59e0b";
        else if (btn.dataset.stream === "arts") btn.style.backgroundColor = "#f43f5e";
        btn.style.color = "#ffffff";
        renderSubjects(btn.dataset.stream);
        trackEvent("view_service", { service_name: `Std 12 ${btn.dataset.stream}` });
      });
    });
  }

  // --- 8. Accessible Enquiry Form & Verified CRM Submission ---
  function initLeadForm() {
    const form = document.getElementById("leadForm");
    if (!form) return;

    const fullNameEl = document.getElementById("fullName");
    const mobileNumEl = document.getElementById("mobileNum");
    const classSelectEl = document.getElementById("classSelect");
    const boardSelectEl = document.getElementById("boardSelect");
    const branchSelectEl = document.getElementById("branchSelect");
    const serviceInputEl = document.getElementById("serviceInput");
    const consentEl = document.getElementById("consentCheckbox");
    const honeypotEl = document.getElementById("websiteUrl");
    const submitBtn = document.getElementById("leadSubmitBtn");
    const formErrorAlert = document.getElementById("formErrorAlert");
    const formSuccessBox = document.getElementById("formSuccessBox");

    let formStarted = false;
    let isSubmitting = false;

    function markStarted() {
      if (!formStarted) {
        formStarted = true;
        trackEvent("form_start", {
          service: serviceInputEl?.value || "NIOS Admission Guidance",
          page_path: window.location.pathname
        });
      }
    }

    [fullNameEl, mobileNumEl, classSelectEl, boardSelectEl, branchSelectEl, consentEl].forEach((el) => {
      if (el) {
        el.addEventListener("focus", markStarted, { once: true });
        el.addEventListener("change", () => clearFieldError(el));
      }
    });

    function clearFieldError(el) {
      if (!el) return;
      el.removeAttribute("aria-invalid");
      const errEl = document.getElementById(el.id + "Error");
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }
    }

    function setFieldError(el, msg) {
      if (!el) return;
      el.setAttribute("aria-invalid", "true");
      const errEl = document.getElementById(el.id + "Error");
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("hidden");
      }
    }

    function showBannerError(msg) {
      if (formErrorAlert) {
        formErrorAlert.textContent = msg;
        formErrorAlert.classList.remove("hidden");
      }
      if (formSuccessBox) {
        formSuccessBox.classList.add("hidden");
      }
    }

    function clearAllErrors() {
      [fullNameEl, mobileNumEl, classSelectEl, boardSelectEl, branchSelectEl, consentEl].forEach(clearFieldError);
      if (formErrorAlert) {
        formErrorAlert.textContent = "";
        formErrorAlert.classList.add("hidden");
      }
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      clearAllErrors();
      if (formSuccessBox) formSuccessBox.classList.add("hidden");

      const name = (fullNameEl?.value || "").replace(/\s+/g, " ").trim();
      const mobile = (mobileNumEl?.value || "").replace(/\D/g, "").trim();
      const intendedClass = classSelectEl?.value || "";
      const previousBoard = boardSelectEl?.value || "";
      const branch = branchSelectEl?.value || "Surat (Ghod Dod Road)";
      const service = serviceInputEl?.value || "NIOS Admission Guidance";
      const consent = Boolean(consentEl?.checked);
      const websiteUrl = honeypotEl?.value || "";

      let firstInvalid = null;

      if (name.length < 2) {
        setFieldError(fullNameEl, "Please enter your full name (at least 2 characters).");
        firstInvalid = firstInvalid || fullNameEl;
      }
      if (!/^\d{10}$/.test(mobile)) {
        setFieldError(mobileNumEl, "Please enter a valid 10-digit mobile number.");
        firstInvalid = firstInvalid || mobileNumEl;
      }
      if (!intendedClass) {
        setFieldError(classSelectEl, "Please select your intended class or exam track.");
        firstInvalid = firstInvalid || classSelectEl;
      }
      if (!previousBoard) {
        setFieldError(boardSelectEl, "Please select your previous education board.");
        firstInvalid = firstInvalid || boardSelectEl;
      }
      if (!consent) {
        setFieldError(consentEl, "Please confirm consent so our counsellor can contact you.");
        firstInvalid = firstInvalid || consentEl;
      }

      if (firstInvalid) {
        trackEvent("form_error", {
          error_type: "validation",
          field: firstInvalid.id,
          page_path: window.location.pathname
        });
        showBannerError("Please check the highlighted fields before submitting.");
        firstInvalid.focus();
        return;
      }

      // Client-side duplicate check (90 seconds)
      const now = Date.now();
      const fingerprint = `${intendedClass}|${previousBoard}|${branch}`;
      try {
        const lastLock = JSON.parse(sessionStorage.getItem(SUBMIT_LOCK_KEY) || "null");
        if (lastLock && lastLock.fp === fingerprint && now - lastLock.ts < 90000) {
          showBannerError("Your enquiry was already submitted moments ago. If urgent, please call or WhatsApp our branch directly.");
          return;
        }
      } catch {}

      isSubmitting = true;
      const originalBtnHtml = submitBtn ? submitBtn.innerHTML : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        submitBtn.textContent = "Submitting Enquiry...";
      }

      try {
        const res = await fetch("/api/lead", {
          method: "POST",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            name,
            mobile,
            intendedClass,
            previousBoard,
            branch,
            service,
            pagePath: window.location.pathname,
            consent,
            websiteUrl
          })
        });

        let data = {};
        try {
          data = await res.json();
        } catch {}

        if (!res.ok || data.accepted !== true) {
          if (data.field) {
            const targetEl = document.getElementById(data.field);
            if (targetEl) setFieldError(targetEl, data.error || "Invalid input.");
          }
          trackEvent("form_error", {
            error_type: "crm_rejected",
            status_code: res.status,
            page_path: window.location.pathname
          });
          showBannerError(data.error || "We could not confirm your enquiry right now. Please call or WhatsApp us directly.");
          return;
        }

        // CRM confirmed acceptance! Save dedupe lock, show confirmation, and fire conversion events
        try {
          sessionStorage.setItem(SUBMIT_LOCK_KEY, JSON.stringify({ fp: fingerprint, ts: Date.now() }));
        } catch {}

        if (formSuccessBox) {
          formSuccessBox.classList.remove("hidden");
        }
        form.reset();

        // Fire conversion events strictly once per confirmed acceptance, with ZERO PII
        if (!form.dataset.conversionRecorded) {
          form.dataset.conversionRecorded = "1";
          trackEvent("generate_lead", {
            service_name: service,
            branch,
            intended_class: intendedClass,
            previous_board: previousBoard
          });

          const currentConsent = getStoredConsent() || { marketing: false };
          if (currentConsent.marketing && typeof window.fbq === "function") {
            window.fbq("track", "Lead", {
              content_name: service,
              content_category: branch
            });
          }
          setTimeout(() => {
            delete form.dataset.conversionRecorded;
          }, 5000);
        }
      } catch (err) {
        trackEvent("form_error", {
          error_type: "network_error",
          page_path: window.location.pathname
        });
        showBannerError("Network error while submitting your enquiry. Please retry or reach us via phone/WhatsApp below.");
      } finally {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute("aria-busy");
          submitBtn.innerHTML = originalBtnHtml;
        }
      }
    });
  }

  // --- 9. Deferred Decorative Effects (Vanta with WebGL guard & VanillaTilt) ---
  function supportsWebGL() {
    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true }) ||
        canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true }) ||
        canvas.getContext("experimental-webgl", { failIfMajorPerformanceCaveat: true });
      if (!gl) return false;
      const loseCtx = gl.getExtension("WEBGL_lose_context");
      if (loseCtx) loseCtx.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = reject;
      document.body.appendChild(s);
    });
  }

  function initDeferredVisuals() {
    const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = navigator.connection && navigator.connection.saveData;
    if (prefersReduced || saveData) return;

    const schedule = window.requestIdleCallback || ((cb) => setTimeout(cb, 900));

    schedule(async () => {
      try {
        const heroEl = document.querySelector("#home[data-vanta='true']");
        if (heroEl && supportsWebGL()) {
          await loadScript("https://cdnjs.cloudflare.com/ajax/libs/three.js/r134/three.min.js");
          await loadScript("https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.net.min.js");
          if (typeof window.VANTA !== "undefined") {
            try {
              window.VANTA.NET({
                el: "#home",
                mouseControls: true,
                touchControls: true,
                gyroControls: false,
                minHeight: 200.0,
                minWidth: 200.0,
                scale: 1.0,
                scaleMobile: 1.0,
                color: 0xd32f2f,
                backgroundColor: 0x0f172a,
                points: 10.0,
                maxDistance: 22.0,
                spacing: 19.0
              });
            } catch {
              const strayCanvas = heroEl.querySelector("canvas.vanta-canvas");
              if (strayCanvas) strayCanvas.remove();
            }
          }
        }

        const hoverCards = document.querySelectorAll(".hover-card");
        if (hoverCards.length > 0 && window.innerWidth >= 768) {
          await loadScript("https://cdnjs.cloudflare.com/ajax/libs/vanilla-tilt/1.8.0/vanilla-tilt.min.js");
          if (typeof window.VanillaTilt !== "undefined") {
            window.VanillaTilt.init(hoverCards, {
              max: 15,
              speed: 400,
              glare: true,
              "max-glare": 0.2,
              scale: 1.05
            });
          }
        }
      } catch {
        // Ignore non-critical visual enhancement failures
      }
    });
  }

  // --- 10. Live Blog Auto-Fetch (Homepage Only) ---
  function initBlogSync() {
    const gridContainer = document.getElementById("blogCardsGrid");
    if (!gridContainer) return;

    const BLOG_ORIGIN = "https://blog.edyoucate.in";
    const statusEl = document.getElementById("blogSyncStatus");

    function parseBlogDate(metaText) {
      if (!metaText) return 0;
      const match = metaText.match(/([A-Za-z]{3,9}\s+\d{1,2},?\s*\d{4})/);
      if (match) {
        const ts = Date.parse(match[1]);
        if (!isNaN(ts)) return ts;
      }
      return 0;
    }

    async function fetchBlogs() {
      try {
        const res = await fetch(BLOG_ORIGIN + "/", {
          method: "GET",
          headers: { Accept: "text/html" },
          cache: "no-cache"
        });
        if (!res.ok) throw new Error("HTTP " + res.status);

        const htmlText = await res.text();
        const doc = new DOMParser().parseFromString(htmlText, "text/html");
        const articles = doc.querySelectorAll(".latest-stories article, .more-stories article, article");
        if (!articles.length) return;

        const stories = [];
        const seenUrls = new Set();

        articles.forEach((art) => {
          const linkEl = art.querySelector("h3 a, h4 a, .card-content a, a");
          if (!linkEl) return;
          const rawHref = linkEl.getAttribute("href") || "";
          if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:")) return;

          const fullUrl = new URL(rawHref, BLOG_ORIGIN + "/").href;
          if (seenUrls.has(fullUrl)) return;

          const title = (linkEl.textContent || art.querySelector("h3, h4")?.textContent || "").trim().replace(/\s+/g, " ");
          const badge = (art.querySelector(".card-badge, .small-card-eyebrow")?.textContent || "").trim().toUpperCase();
          const isNios = badge.includes("NIOS") || title.toUpperCase().includes("NIOS") || fullUrl.toLowerCase().includes("nios");
          if (!isNios) return;

          seenUrls.add(fullUrl);
          const excerpt = (art.querySelector(".card-content p, .small-card-content p, p")?.textContent || "").trim().replace(/\s+/g, " ");
          const imgEl = art.querySelector(".card-image img, .small-card-image img, img");
          let imgSrc = imgEl?.getAttribute("src") || "";
          imgSrc = imgSrc ? new URL(imgSrc, BLOG_ORIGIN + "/").href : "";
          const meta = (art.querySelector(".card-meta")?.textContent || "OCT 2026 • 11 MIN READ")
            .trim()
            .replace(/\s+/g, " ");

          stories.push({
            title,
            url: fullUrl,
            imgSrc,
            meta,
            excerpt,
            timestamp: parseBlogDate(meta)
          });
        });

        stories.sort((a, b) => b.timestamp - a.timestamp);
        if (!stories.length) return;

        const mostRecent = stories[0];
        const latestLink = document.getElementById("latestBlogLink");
        const latestImg = document.getElementById("latestBlogImg");
        const latestTitle = document.getElementById("latestBlogTitle");
        const latestExcerpt = document.getElementById("latestBlogExcerpt");

        if (latestLink) latestLink.href = mostRecent.url;
        if (latestImg && mostRecent.imgSrc) {
          latestImg.src = mostRecent.imgSrc;
          latestImg.alt = mostRecent.title;
        }
        if (latestTitle) latestTitle.textContent = mostRecent.title;
        if (latestExcerpt && mostRecent.excerpt) latestExcerpt.textContent = mostRecent.excerpt;

        if (statusEl) {
          statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Auto-synced (${stories.length} NIOS guides live from blog.edyoucate)`;
        }
      } catch {
        // Keep static fallback blog cards cleanly
      }
    }

    const schedule = window.requestIdleCallback || ((cb) => setTimeout(cb, 500));
    schedule(fetchBlogs);
  }

  // Initialize on DOMContentLoaded
  function boot() {
    initConsentBanner();
    initAnalyticsTracking();
    initNavigation();
    initReveal();
    initMarquee();
    initYouTubeFacades();
    initStreamExplorer();
    initLeadForm();
    initBlogSync();
    window.addEventListener("load", initDeferredVisuals, { once: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
