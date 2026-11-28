// Set this to the deployed Google Apps Script Web App URL ending in /exec.
const API_URL = "https://script.google.com/macros/s/AKfycbzB2kmrKhUSkVfanum62V450SX8Zl4XOgK0A2QxYfYdPbxaw4PGRQkEjJ-Jxw5hpjA1/exec";
const EVENT_ISO = "2027-01-03T05:30:00+05:30";
const REG_OPEN = new Date("2026-11-28T00:00:00+05:30");
const REG_CLOSE = new Date("2026-12-27T23:59:59+05:30");
const FEE = 299;
const MAX_PARTICIPANTS = 10;
const UPI_ID = "msddineshp2004@okhdfcbank";
const form = document.getElementById("registrationForm");
const steps = [...document.querySelectorAll(".form-step")];
let currentStep = 1;
let participants = [];      // saved participants
let editingIndex = null;    // index being edited, null = new participant
const NAME_RE = /^[\p{L}\p{M} .'-]{2,100}$/u;   // same rule as the backend

/* ---------- age & category (age on 03/01/2027) ---------- */
function ageOnEvent(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (y > 2027 || (y === 2027 && (mo > 1 || (mo === 1 && d > 3)))) return null;
  let age = 2027 - y;
  if (mo > 1 || (mo === 1 && d > 3)) age--;
  return age;
}
function selected(name) { return form.querySelector(`[name="${name}"]:checked`)?.value || ""; }
function categoryFor(gender, age) {
  if (!gender || age === null) return "";
  if (age >= 5 && age <= 14) return gender === "Male" ? "Under-14 Boys – 3 KM" : "Under-14 Girls – 3 KM";
  if (age >= 15) return gender === "Male" ? "Open Male – 5 KM" : "Open Female – 5 KM";
  return "";
}
function updateEligibility() {
  const age = ageOnEvent(form.elements.dob.value);
  const category = categoryFor(selected("gender"), age);
  document.getElementById("ageDisplay").textContent = age === null ? "—" : `${age} YEARS`;
  const label = document.getElementById("categoryDisplay");
  if (age !== null && age < 5) label.textContent = "NOT ELIGIBLE · Minimum age is 5 years";
  else label.textContent = category || "Select gender and date of birth";
}
form.addEventListener("change", e => { if (e.target.name === "dob" || e.target.name === "gender") updateEligibility(); });
form.elements.utr.addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 12); });
["phone", "emergencyPhone", "pin"].forEach(n => form.elements[n].addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, ""); }));

/* ---------- step navigation ---------- */
function showStep(n) {
  currentStep = n;
  steps.forEach(el => el.classList.toggle("active", Number(el.dataset.step) === n));
  document.querySelectorAll("[data-step-label]").forEach(el => {
    const k = Number(el.dataset.stepLabel);
    el.classList.toggle("active", k === n);
    el.classList.toggle("done", k < n);
  });
  document.getElementById("step1Title").textContent = editingIndex !== null ? `Edit participant ${editingIndex + 1}` : `Participant ${participants.length + 1} details`;
  if (n === 3) renderParticipants();
  window.scrollTo({ top: document.getElementById("register").offsetTop - 75, behavior: "smooth" });
}
function validateStep(n) {
  const section = steps[n - 1];
  const fields = [...section.querySelectorAll("input,select")].filter(el => el.type !== "file");
  for (const field of fields) {
    if (field.type === "radio") {
      const group = section.querySelectorAll(`[name="${field.name}"]`);
      if (field.required && ![...group].some(x => x.checked)) { group[0].focus(); alert("Please choose " + field.name.replace(/([A-Z])/g, " $1").toLowerCase() + "."); return false; }
      continue;
    }
    if (!field.checkValidity()) { field.reportValidity(); return false; }
  }
  if (n === 1 && !NAME_RE.test(form.elements.fullName.value.trim())) { form.elements.fullName.focus(); alert("Please enter a valid name (letters only, English or Tamil)."); return false; }
  if (n === 2 && !NAME_RE.test(form.elements.emergencyName.value.trim())) { form.elements.emergencyName.focus(); alert("Please enter a valid emergency contact name (letters only)."); return false; }
  if (n === 1) {
    const age = ageOnEvent(form.elements.dob.value);
    if (age === null || !categoryFor(selected("gender"), age)) {
      alert("Participant is not eligible. Minimum age is 5 years (age on 03/01/2027).");
      return false;
    }
  }
  return true;
}
function isBlankParticipantForm() {
  return !form.elements.fullName.value.trim() && !form.elements.dob.value && !form.elements.phone.value.trim();
}
function readParticipant() {
  const d = new FormData(form);
  const age = ageOnEvent(d.get("dob"));
  return {
    fullName: d.get("fullName").trim(), phone: d.get("phone").trim(), gender: d.get("gender"), dob: d.get("dob"),
    age, category: categoryFor(d.get("gender"), age), email: d.get("email").trim(), bloodGroup: d.get("bloodGroup"),
    shirtSize: d.get("shirtSize"), street: d.get("street").trim(), city: d.get("city").trim(), state: d.get("state").trim(),
    pin: d.get("pin").trim(), emergencyRelationship: d.get("emergencyRelationship"), emergencyName: d.get("emergencyName").trim(),
    emergencyPhone: d.get("emergencyPhone").trim(), declaration1: d.get("declaration1") === "on",
    declaration2: d.get("declaration2") === "on", privacyConsent: d.get("privacyConsent") === "on"
  };
}
// Validates steps 1+2 for the participant in the form and saves it to the list.
function commitCurrent() {
  if (isBlankParticipantForm() && participants.length && editingIndex === null) return true;
  if (!validateStep(1)) { showStep(1); return false; }
  if (!validateStep(2)) { showStep(2); return false; }
  const p = readParticipant();
  const dup = participants.some((x, i) => i !== editingIndex && x.fullName.toLowerCase() === p.fullName.toLowerCase() && x.dob === p.dob);
  if (dup) { alert("This participant (same name and date of birth) is already added."); showStep(1); return false; }
  if (editingIndex !== null) participants[editingIndex] = p; else participants.push(p);
  editingIndex = null;
  resetFormForNext(p);
  return true;
}
function resetFormForNext(prev) {
  form.reset();
  if (prev) {   // siblings usually share address & emergency contact; editable on step 2
    ["street", "city", "state", "pin", "emergencyName", "emergencyPhone"].forEach(k => form.elements[k].value = prev[k]);
    form.elements.emergencyRelationship.value = prev.emergencyRelationship;
  } else form.elements.state.value = "Tamil Nadu";
  updateEligibility();
}
function loadParticipant(p) {
  form.reset();
  ["fullName", "phone", "dob", "email", "bloodGroup", "street", "city", "state", "pin", "emergencyRelationship", "emergencyName", "emergencyPhone"].forEach(k => form.elements[k].value = p[k]);
  form.querySelector(`[name="gender"][value="${p.gender}"]`).checked = true;
  form.querySelector(`[name="shirtSize"][value="${p.shirtSize}"]`).checked = true;
  ["declaration1", "declaration2", "privacyConsent"].forEach(k => form.elements[k].checked = !!p[k]);
  updateEligibility();
}
function goTo(n) {
  if (n === currentStep) return;
  if (n < currentStep) { showStep(n); return; }
  // after "+ Add another participant" the form is blank: let the user go straight back to payment
  if (n === 3 && participants.length && editingIndex === null && isBlankParticipantForm()) { showStep(3); return; }
  if (currentStep === 1) {
    if (!validateStep(1)) return;
    if (n === 2) { showStep(2); return; }
  }
  if (currentStep === 2 || n === 3) {
    if (!commitCurrent()) return;
    showStep(3);
  }
}
form.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "file" && currentStep < 3) { e.preventDefault(); goTo(currentStep + 1); }
});
document.querySelectorAll("[data-step-label]").forEach(b => b.addEventListener("click", () => goTo(Number(b.dataset.stepLabel))));
document.querySelectorAll(".next-step").forEach(b => b.addEventListener("click", () => goTo(currentStep + 1)));
document.querySelectorAll(".prev-step").forEach(b => b.addEventListener("click", () => showStep(currentStep - 1)));

/* ---------- participant list on payment step ---------- */
function renderParticipants() {
  const list = document.getElementById("participantList");
  list.innerHTML = participants.map((p, i) =>
    `<div class="participant-item"><div><b>${i + 1}. ${escapeHtml(p.fullName)}</b><small>${escapeHtml(p.category)} · Age ${p.age} · ${escapeHtml(p.phone)}</small></div><div class="p-actions"><button type="button" data-edit="${i}">EDIT</button><button type="button" class="remove" data-remove="${i}">REMOVE</button></div></div>`).join("");
  const n = participants.length, total = n * FEE;
  document.getElementById("totalAmount").textContent = "₹" + total;
  document.getElementById("totalNote").textContent = `₹${FEE} × ${n} participant${n === 1 ? "" : "s"}`;
  document.getElementById("payNote").textContent = `Pay exactly ₹${total} in one payment using Google Pay, PhonePe, Paytm or another UPI app. Check the amount and recipient before paying.` + (n > 1 ? ` The QR shows ₹${FEE}; if your app allows, change the amount to ₹${total}.` : "");
  document.getElementById("addParticipant").disabled = n >= MAX_PARTICIPANTS;
  document.getElementById("submitBtn").disabled = n === 0;
}
document.getElementById("participantList").addEventListener("click", e => {
  const edit = e.target.dataset.edit, remove = e.target.dataset.remove;
  if (edit !== undefined) { editingIndex = Number(edit); loadParticipant(participants[editingIndex]); showStep(1); }
  if (remove !== undefined) {
    const i = Number(remove);
    if (!confirm(`Remove ${participants[i].fullName}?`)) return;
    participants.splice(i, 1);
    if (!participants.length) { editingIndex = null; resetFormForNext(null); showStep(1); } else renderParticipants();
  }
});
document.getElementById("addParticipant").addEventListener("click", () => {
  if (participants.length >= MAX_PARTICIPANTS) return;
  editingIndex = null;
  resetFormForNext(participants[participants.length - 1]);
  showStep(1);
});

/* ---------- misc UI ---------- */
document.getElementById("copyUpi").addEventListener("click", async () => { try { await navigator.clipboard.writeText(UPI_ID); document.getElementById("copyUpi").textContent = "COPIED"; } catch (e) { alert("UPI ID: " + UPI_ID); } });
document.querySelector(".menu-toggle").addEventListener("click", () => document.querySelector("nav").classList.toggle("open"));
document.querySelectorAll("nav a").forEach(a => a.addEventListener("click", () => document.querySelector("nav").classList.remove("open")));
function countdown() {
  const diff = new Date(EVENT_ISO).getTime() - Date.now();
  const vals = diff <= 0 ? [0, 0, 0, 0] : [Math.floor(diff / 86400000), Math.floor(diff / 3600000) % 24, Math.floor(diff / 60000) % 60, Math.floor(diff / 1000) % 60];
  ["days", "hours", "minutes", "seconds"].forEach((id, i) => document.getElementById(id).textContent = String(vals[i]).padStart(2, "0"));
}
countdown(); setInterval(countdown, 1000);

/* ---------- registration window: 28/11/2026 to 27/12/2026 11:59 PM IST ---------- */
function windowState() { const t = Date.now(); return t < REG_OPEN ? "before" : t > REG_CLOSE ? "after" : "open"; }
(function applyWindow() {
  const s = windowState();
  if (s === "open") return;
  const box = document.getElementById("regClosed");
  box.hidden = false;
  box.innerHTML = s === "before" ? "<b>Registration opens on 28 November 2026.</b> Please come back then." : "<b>Registration closed on 27 December 2026 at 11:59 PM.</b> Thank you for your interest.";
  form.hidden = true; document.querySelector(".steps").hidden = true;
})();

/* ---------- screenshot helper: shrink very large photos so they upload on mobile ---------- */
async function prepareScreenshot(file) {
  const LIMIT = 4 * 1024 * 1024;
  if (file.size <= LIMIT) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
    if (blob && blob.size <= LIMIT) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) { /* fall through */ }
  return null;
}

/* ---------- submit ---------- */
async function apiRequest(payload) {
  if (!API_URL.startsWith("https://script.google.com/")) throw new Error("Backend is not configured. Add the deployed Apps Script URL in script.js.");
  const response = await fetch(API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload), redirect: "follow" });
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || "Request failed.");
  return result;
}
form.addEventListener("submit", async e => {
  e.preventDefault();
  const errorBox = document.getElementById("formError"); errorBox.textContent = "";
  if (windowState() !== "open") { errorBox.textContent = "Registration is not open."; return; }
  if (!participants.length) { errorBox.textContent = "Add at least one participant."; return; }
  if (!isBlankParticipantForm() && editingIndex !== null) { errorBox.textContent = "Finish editing the participant (step 2) before submitting."; return; }
  if (!validateStep(3)) return;
  let file = document.getElementById("paymentScreenshot").files[0];
  if (!file) { errorBox.textContent = "Upload your payment screenshot."; return; }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { errorBox.textContent = "Only JPG, PNG or WEBP screenshots are accepted."; return; }
  file = await prepareScreenshot(file);
  if (!file) { errorBox.textContent = "Screenshot is too large. Please upload a smaller screenshot (under 4 MB)."; return; }
  const utr = form.elements.utr.value.trim();
  if (!/^\d{12}$/.test(utr)) { errorBox.textContent = "UTR must be exactly 12 digits."; return; }
  const btn = document.getElementById("submitBtn"); btn.disabled = true; btn.textContent = "SUBMITTING…";
  try {
    const base64 = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1]); r.onerror = reject; r.readAsDataURL(file); });
    const total = participants.length * FEE;
    const result = await apiRequest({ action: "submitRegistration", participants, utr, amount: total, screenshot: { name: file.name, mimeType: file.type, base64 } });
    form.hidden = true; document.querySelector(".steps").hidden = true;
    const panel = document.getElementById("successPanel"); panel.hidden = false;
    const regs = result.registrations;
    if (result.whatsapp) document.getElementById("whatsappLink").href = result.whatsapp;
    const numBox = document.querySelector(".success-number");
    numBox.classList.toggle("multi", regs.length > 1);
    document.getElementById("successRegLabel").textContent = regs.length > 1 ? "YOUR REGISTRATION NUMBERS" : "YOUR REGISTRATION NUMBER";
    document.getElementById("successRegNo").innerHTML = regs.map(r => `<span>${escapeHtml(r.registrationNumber)}</span>`).join("");
    document.getElementById("successDetails").innerHTML = regs.map(r => `<b>${escapeHtml(r.registrationNumber)} · ${escapeHtml(r.fullName)}</b><br>${escapeHtml(r.category)}`).join("<br><br>") + `<br><br>Total paid: ₹${total} (₹${FEE} × ${regs.length})`;
    panel.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (err) { errorBox.textContent = err.message; btn.disabled = false; btn.textContent = "SUBMIT REGISTRATION ↗"; }
});
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
document.querySelector("[data-step-label=\"1\"]").classList.add("active");
updateEligibility();
