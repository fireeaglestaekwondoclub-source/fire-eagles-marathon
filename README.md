# FIRE EAGLES TAEKWONDO CLUB – Marathon Registration (v2.1)

GitHub Pages frontend + Google Apps Script backend + Google Sheets + private Drive payment proofs + email confirmations + organiser admin page.

## Event rules built in
- Event: 03/01/2027, 05:30 AM, Anna Stadium, Trichy
- Registration window (enforced in browser AND backend, IST): 28/11/2026 00:00 to 27/12/2026 11:59 PM
- Fee: ₹299 per participant. Several participants can be registered in one payment (total = participants × ₹299, max 10)
- Age is calculated on 03/01/2027. Under 5: not eligible.
  - Under-14 Boys / Girls, 3 KM: age 5–14
  - Open Male / Female, 5 KM: age 15 and above
- UTR must be exactly 12 digits; one UTR can only be used once

## Project structure
```text
index.html  style.css  script.js
assets/marathon-poster.jpeg   assets/GooglePay_QR_Club.png
admin/admin.html
google-apps-script/Code.gs
```

## Backend setup
1. Create a dedicated Google Spreadsheet; copy its ID. Create a private Drive folder for payment proofs; copy its ID.
2. Extensions → Apps Script. Paste `google-apps-script/Code.gs`. Set project timezone to `Asia/Kolkata`.
3. Project Settings → Script Properties, add:
   - `SPREADSHEET_ID`
   - `PAYMENT_FOLDER_ID`
   - `ADMIN_EMAILS` = comma-separated authorised admin emails (set here, NOT in code or GitHub)
4. Run `setupWorkbook()` once (creates the 7 tabs; the UTR column is set to plain text). Do not run it again after registrations start: it clears data.
5. Run `setAdminPassword("YOUR-STRONG-PASSWORD")` once from the editor, then delete the password text from the editor. Only its hash is stored.
6. Deploy → New deployment → Web app, Execute as **Me**, Access **Anyone**. Copy the `/exec` URL.
7. Paste the `/exec` URL into `script.js` and `admin/admin.html` (`API_URL`).
8. Push everything to GitHub and enable Pages (Settings → Pages → `main` / root).

## Multi-participant flow
Step 1 (Participant details 1) → Step 2 (Participant details 2) → Payment. Payment lists each participant with **Edit** and **Remove**; **+ Add another participant** returns to step 1 (address and emergency contact are prefilled, declarations must be ticked again). Step headers are clickable. One payment screenshot and one 12-digit UTR cover the whole group.

Each participant gets their own registration number, row, category entry and BIB. Admin can verify one person or **VERIFY GROUP** for every pending row sharing the UTR.

## Admin access
- Login needs an email listed in `ADMIN_EMAILS` plus the administrator password.
- 5 wrong attempts lock that email for 15 minutes; sessions last 6 hours.
- Never share the password with participants or commit it to GitHub.

## Important payment note
The QR image encodes ₹299. For groups, participants must pay the full total in one transaction. If their UPI app locks the amount at ₹299, replace the QR with an open-amount QR for the same UPI ID. Always compare the actual bank credit before verifying.

## Test plan
1. 15/05/2015 male → age 11 → Under-14 Boys. 10/06/2016 female → Under-14 Girls.
2. 10/06/2010 male → age 16 → **Open Male 5 KM**. 10/06/2011 female → age 15 → Open Female.
3. 10/05/2000 male → Open Male. Born after 03/01/2022 → blocked.
4. Add 3 participants, edit one, remove one → total = 2 × ₹299.
5. UTR with 11 or 13 digits rejected; same UTR twice rejected.
6. Before 28/11/2026 or after 27/12/2026 11:59 PM → form hidden, backend rejects.
7. Admin: wrong email, wrong password, correct login; verify one; verify group; check BIBs are unique and sequential per category (M100, M101…).
8. Reports count verified rows only.

## v2.1 fixes (design and flow unchanged)
- Age/category maths no longer depends on the Apps Script time zone (was wrong on the cut-off dates if the project was not set to Asia/Kolkata).
- Tamil names accepted (name rule is "letters, spaces, . ' -" in any language); emergency contact name validated the same way.
- Spreadsheet formula injection blocked: text starting with = + - @ is stored with a leading apostrophe; address/email length limits added.
- Same person (name + date of birth) cannot be registered twice unless the earlier row was REJECTED.
- Payment screenshot must really be a JPG/PNG/WEBP; photos over 4 MB are shrunk automatically in the browser.
- Admins listed in `ADMIN_EMAILS` are given view access to each uploaded proof (the file itself stays private).
- Report tabs use live formulas, so they are no longer rebuilt on every submit or verify (faster, fewer lock timeouts).
- Pressing Enter in the form moves to the next step; "Add another participant" no longer traps you away from Payment.
- WhatsApp group link is no longer in the page source; it is returned by the backend only after a successful registration.
- admin.html is marked noindex.

After pasting the new `Code.gs`: Deploy → Manage deployments → Edit → New version (the `/exec` URL stays the same). Do NOT run `setupWorkbook()` again.

## v2.1 fixes (design and flow unchanged)
- Age/category maths no longer depends on the Apps Script time zone (was wrong on the cut-off dates if the project was not set to Asia/Kolkata).
- Tamil names accepted (name rule is "letters, spaces, . ' -" in any language); emergency contact name validated the same way.
- Spreadsheet formula injection blocked: text starting with = + - @ is stored with a leading apostrophe; address/email length limits added.
- Same person (name + date of birth) cannot be registered twice unless the earlier row was REJECTED.
- Payment screenshot must really be a JPG/PNG/WEBP; photos over 4 MB are shrunk automatically in the browser.
- Admins listed in `ADMIN_EMAILS` are given view access to each uploaded proof (the file itself stays private).
- Report tabs use live formulas, so they are no longer rebuilt on every submit or verify (faster, fewer lock timeouts).
- Pressing Enter in the form moves to the next step; "Add another participant" no longer traps you away from Payment.
- WhatsApp group link is no longer in the page source; it is returned by the backend only after a successful registration.
- admin.html is marked noindex.

After pasting the new `Code.gs`: Deploy → Manage deployments → Edit → New version (the `/exec` URL stays the same). Do NOT run `setupWorkbook()` again.
