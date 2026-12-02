document.addEventListener("DOMContentLoaded", () => {
  console.log("✅ contact.js loaded");

  // ============================================================
  // 0. CONFIGURARE ȘI SELECTORI
  // ============================================================
  const MAX_WORDS = 500;
  const form = document.getElementById("contact-form");

  // Safety check
  if (!form) {
    console.error("❌ Form #contact-form not found!");
    return;
  }

  // Modul hard de mentenanță: câmpurile sunt deja dezactivate din EJS.
  // Nu mai pornim validarea și submit-ul, ca să nu poată fi ocolite.
  if (window.__AK_CONTACT_BLOCKED) {
    console.log("🛠️ Formularul este dezactivat temporar (mentenanță).");
    return;
  }

  const textarea = document.getElementById("mesaj");
  const wordCountEl = document.getElementById("word-count");
  const inputs = Array.from(form.querySelectorAll(".input-wrap input"));
  const resetBtn = document.getElementById("reset-btn");
  const formMessage = document.getElementById("form-message");
  const consent = document.getElementById("consent");
  const consentWrap = document.getElementById("consent-wrap");
  const consentError = document.getElementById("consent-error");
  const submitBtn = document.getElementById("submit-btn");

  // Inițializare contor
  if (wordCountEl) wordCountEl.textContent = MAX_WORDS;

  if (document.activeElement) {
    document.activeElement.blur();
  }

  // ============================================================
  // 1. FUNCȚII AJUTĂTOARE
  // ============================================================

  function isValidEmail(email) {
    // Same rules as the server, so the form doesn't accept an email
    // that the API will later reject.
    return email.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email);
  }

  function handleLabels(el) {
    const wrap = el.closest("div");
    if (!wrap) return;
    if (el.value.trim() !== "") wrap.classList.add("filled");
    else wrap.classList.remove("filled");
  }

  function clearFieldError(field) {
    const wrap =
      field.closest(".input-wrap") || field.closest(".textarea-wrap");
    if (!wrap) return;
    wrap.classList.remove("error");
    const help = wrap.querySelector(".field-error");
    if (help) help.remove();
  }

  function showFieldError(field, msg) {
    const wrap =
      field.closest(".input-wrap") || field.closest(".textarea-wrap");
    if (wrap) {
      wrap.classList.add("error");
      if (!wrap.querySelector(`.field-error`)) {
        const err = document.createElement("div");
        err.className = "field-error";
        if (field.id === "email") err.classList.add("email-long-error");
        err.textContent = msg;
        wrap.appendChild(err);
      }
    }
  }

  function showConsentError() {
    if (consentWrap) consentWrap.classList.add("error");
    if (consentError) consentError.hidden = false;
  }

  function clearConsentError() {
    if (consentWrap) consentWrap.classList.remove("error");
    if (consentError) consentError.hidden = true;
  }

  // Butonul de trimite rămâne inactiv până când utilizatorul
  // bifează consimțământul (required).
  function updateSubmitState() {
    if (!submitBtn) return;
    submitBtn.disabled = !consent || !consent.checked;
  }

  function resetFormUI() {
    [...inputs, textarea].forEach((el) => {
      if (!el) return;
      el.value = "";
      const wrap = el.closest("div");
      if (wrap) {
        wrap.classList.remove("filled", "focus", "error");
        const helper = wrap.querySelector(".field-error");
        if (helper) helper.remove();
      }
      handleLabels(el);
    });
    if (consent) consent.checked = false;
    clearConsentError();
    updateSubmitState();

    if (wordCountEl) {
      wordCountEl.textContent = MAX_WORDS;
      wordCountEl.classList.remove("zero");
    }
  }

  // ============================================================
  // 2. EVENIMENTE UI (Focus, Blur, Input)
  // ============================================================
  [...inputs, textarea].forEach((el) => {
    if (!el) return;
    el.addEventListener("focus", () => {
      el.closest("div").classList.add("focus");
      clearFieldError(el);
    });
    el.addEventListener("blur", () => {
      el.closest("div").classList.remove("focus");
      handleLabels(el);
    });
    el.addEventListener("input", () => {
      handleLabels(el);
      clearFieldError(el);
    });
    handleLabels(el);
  });

  function markRequiredFields() {
    const requiredFields = Array.from(
      form.querySelectorAll("input[required], textarea[required]"),
    );
    requiredFields.forEach((f) => {
      const wrap = f.closest(".input-wrap") || f.closest(".textarea-wrap");
      if (wrap) wrap.classList.add("required");
    });
  }
  markRequiredFields();

  if (consent) {
    consent.addEventListener("change", () => {
      if (consent.checked) clearConsentError();
      updateSubmitState();
    });
    updateSubmitState();
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      resetFormUI();
      if (formMessage) formMessage.textContent = "";
    });
  }

  // ============================================================
  // 3. SECURITATE & LOGICĂ CUVINTE (NO PASTE ALLOWED)
  // ============================================================
  function getWordCount(str) {
    return str.trim().split(/\s+/).filter(Boolean).length;
  }

  if (textarea) {
    // A. BLOCARE TASTARE CÂND E PLIN
    textarea.addEventListener("keydown", function (e) {
      const count = getWordCount(textarea.value);
      const allowedKeys = [
        "Backspace",
        "Delete",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Tab",
        "Escape",
        "Control",
        "Meta",
        "Alt",
        "Shift",
      ];

      if (e.ctrlKey || e.metaKey) return;

      if (count >= MAX_WORDS && !allowedKeys.includes(e.key)) {
        const isSpace = e.key === " " || e.key === "Enter";
        if (isSpace || !allowedKeys.includes(e.key)) {
          e.preventDefault();
        }
      }
    });

    // B. UPDATE CONTOR
    // (lipirea și tragerea textului sunt permise; limita de 500 de cuvinte
    //  rămâne singura restricție)
    textarea.addEventListener("input", function () {
      // Safety net: dacă cumva intră text, îl tăiem
      let words = textarea.value.trim().split(/\s+/).filter(Boolean);

      if (words.length > MAX_WORDS) {
        textarea.value = words.slice(0, MAX_WORDS).join(" ");
      }

      const currentCount = getWordCount(textarea.value);
      const remaining = MAX_WORDS - currentCount;

      if (wordCountEl) {
        wordCountEl.textContent = remaining > 0 ? remaining : 0;
        if (remaining <= 0) wordCountEl.classList.add("zero");
        else wordCountEl.classList.remove("zero");
      }
    });
  }

  // ============================================================
  // 4. SUBMIT & SERVER COMMUNICATION
  // ============================================================
  form.addEventListener("submit", (e) => {
    console.log("📤 Form submit event triggered");
    e.preventDefault();

    if (window.__AK_CONTACT_BLOCKED) {
      if (formMessage) {
        formMessage.style.color = "#ff4d4f";
        formMessage.textContent = "Formularul este temporar dezactivat pentru mentenanță.";
      }
      return;
    }

    if (formMessage) formMessage.textContent = "";

    let valid = true;

    // Validare Nume sau poreclă
    const nume = document.getElementById("nume");
    if (nume && !nume.value.trim()) {
      valid = false;
      showFieldError(nume, "Te rog introduce un nume sau o poreclă.");
    }

    // Validare Email
    const email = document.getElementById("email");
    if (email) {
      const val = email.value.trim();
      if (!val) {
        valid = false;
        showFieldError(email, "Te rog introduce-ți adresa de email.");
      } else if (!isValidEmail(val)) {
        valid = false;
        showFieldError(email, "Adresa de email nu este validă.");
      }
    }

    // Validare Mesaj
    if (textarea && !textarea.value.trim()) {
      valid = false;
      showFieldError(
        textarea,
        "Te rog introduce-ți mesajul pentru a-l trimite.",
      );
    }

    // Validare Consimțământ
    if (consent && !consent.checked) {
      valid = false;
      showConsentError();
    }

    if (!valid) {
      console.log("❌ Validation failed on client.");
      return;
    }

    if (formMessage) {
      formMessage.style.color = "#333";
      formMessage.textContent = "Se trimite...";
    }

    const payload = {
      nume: document.getElementById("nume")?.value.trim() || "",
      email: document.getElementById("email")?.value.trim() || "",
      mesaj: textarea.value.trim() || "",
      consent: consent ? consent.checked === true : false,
    };

    const isBackendOrigin =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      /\.onrender\.com$/i.test(window.location.hostname);
    const API_URL = isBackendOrigin
      ? '/contact/send'
      : 'https://artorias-kingdom.onrender.com/contact/send';

    const headers = { "Content-Type": "application/json" };
    try {
      const staffToken = localStorage.getItem("ak_staff_token");
      if (staffToken) headers["x-staff-token"] = staffToken;
    } catch {}

    fetch(API_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
    })
      .then(async (res) => {
        const data = await res.json();

        if (res.ok && data.ok) {
          if (formMessage) {
            formMessage.style.color = "#2ecc71";
            formMessage.textContent = "Mesaj trimis cu succes!";
          }
          resetFormUI();
        } else {
          if (formMessage) {
            formMessage.style.color = "#ff4d4f";
            if (data.error) {
              formMessage.textContent = data.error;
            } else {
              formMessage.textContent = "Eroare necunoscută. Încearcă din nou.";
            }
          }
        }
      })
      .catch((err) => {
        console.error("Network Error:", err);
        if (formMessage) {
          formMessage.style.color = "#ff4d4f";
          formMessage.textContent =
            "Eroare de conexiune. Serverul nu răspunde.";
        }
      });
  });
});
