/**
 * FIRE EAGLES MARATHON - Google Apps Script backend (v2).
 * Required Script Properties:
 *   SPREADSHEET_ID, PAYMENT_FOLDER_ID, ADMIN_PASSWORD_HASH (via setAdminPassword()),
 *   ADMIN_EMAILS  = comma-separated list of authorised administrator emails (set manually; keep out of GitHub)
 * Run setupWorkbook() once, then setAdminPassword().
 */
const CFG = {
  FEE: 299,
  MAX_GROUP: 10,
  EVENT_DATE: new Date("2027-01-03T00:00:00+05:30"),
  EVENT_YMD: {y:2027,m:1,d:3},   // used for age maths so it never depends on the script time zone
  EVENT_LABEL: "03 January 2027, 05:30 AM",
  REG_OPEN: new Date("2026-11-28T00:00:00+05:30"),
  REG_CLOSE: new Date("2026-12-27T23:59:59+05:30"),
  VENUE: "Anna Stadium, Race Course Road, Tiruchirappalli, Tamil Nadu – 620023",
  UPI: "msddineshp2004@okhdfcbank",
  WHATSAPP: "https://chat.whatsapp.com/EtnsmdwZ28P3voy22fwoFF?s=cl&p=a&iam=2",
  MASTER: "MASTER REGISTRATION",
  HEADERS: ["Registration Number","Timestamp","Full Name","WhatsApp Number","Emergency Contact Relationship","Emergency Contact Name","Emergency Contact Number","Gender","DOB","Age","T-Shirt Size","Category","Email","Blood Group","Street Address","City","State","PIN Code","Transaction ID","Declaration 1","Declaration 2","BIB Number","Payment Screenshot","Verified"],
  CATEGORIES: {
    "Under-14 Boys – 3 KM": {sheet:"UNDER-14 BOYS 3 KM",prefix:"M",start:100},
    "Under-14 Girls – 3 KM": {sheet:"UNDER-14 GIRLS 3 KM",prefix:"F",start:200},
    "Open Male – 5 KM": {sheet:"OPEN MALE 5 KM",prefix:"M",start:300},
    "Open Female – 5 KM": {sheet:"OPEN FEMALE 5 KM",prefix:"F",start:400}
  }
};
const CATEGORY_HEADERS = ["S.No","Registration Number","Name","BIB Number","Phone Number","Emergency Contact Number"];
const TAB_NAMES = [CFG.MASTER,"UNDER-14 BOYS 3 KM","UNDER-14 GIRLS 3 KM","OPEN MALE 5 KM","OPEN FEMALE 5 KM","T-SHIRT SIZE REPORT","PAYMENT REPORT"];

function doGet() {
  return json_({ok:true,service:"Fire Eagles Marathon API",version:"2.2"});
}
function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    let result;
    switch(body.action) {
      case "submitRegistration": result = submitRegistration_(body); break;
      case "adminLogin": result = adminLogin_(body.email, body.password); break;
      case "adminList": requireAdmin_(body.token); result = adminList_(); break;
      case "adminUpdatePayment": requireAdmin_(body.token); result = adminUpdatePayment_(body.registrationNumber, body.status); break;
      case "adminUpdateGroup": requireAdmin_(body.token); result = adminUpdateGroup_(body.utr, body.status); break;
      default: throw new Error("Unknown action.");
    }
    return json_(Object.assign({ok:true}, result || {}));
  } catch(err) {
    return json_({ok:false,error:String(err.message || err)});
  }
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function props_() { return PropertiesService.getScriptProperties(); }
function ss_() {
  const id = props_().getProperty("SPREADSHEET_ID");
  if (!id) throw new Error("SPREADSHEET_ID is not configured in Script Properties.");
  return SpreadsheetApp.openById(id);
}
function setupWorkbook() {
  const ss = ss_();
  const existing = ss.getSheets();
  // Preserve the first sheet, create required tabs, then remove extras so exactly seven remain.
  let master = ss.getSheetByName(CFG.MASTER);
  if (!master) { master = existing[0]; master.setName(CFG.MASTER); }
  TAB_NAMES.forEach(name => { if (!ss.getSheetByName(name)) ss.insertSheet(name); });
  ss.getSheets().forEach(sh => { if (TAB_NAMES.indexOf(sh.getName()) < 0) ss.deleteSheet(sh); });
  const m = ss.getSheetByName(CFG.MASTER);
  m.clear(); m.getRange(1,1,1,CFG.HEADERS.length).setValues([CFG.HEADERS]); styleHeader_(m,CFG.HEADERS.length); m.setFrozenRows(1);
  m.getRange("S:S").setNumberFormat("@"); // UTR as plain text so leading zeros are kept
  applyStatusDropdown();
  Object.keys(CFG.CATEGORIES).forEach(k => {
    const sh=ss.getSheetByName(CFG.CATEGORIES[k].sheet); sh.clear();
    sh.getRange(1,1,1,CATEGORY_HEADERS.length).setValues([CATEGORY_HEADERS]); styleHeader_(sh,CATEGORY_HEADERS.length); sh.setFrozenRows(1);
  });
  buildReports_();
  Logger.log("Workbook initialised with exactly seven sheets.");
}
function styleHeader_(sh,n) {
  sh.getRange(1,1,1,n).setBackground("#171717").setFontColor("#ffffff").setFontWeight("bold");
  sh.autoResizeColumns(1,n);
}
function setAdminPassword(password) {
  if (!password || String(password).length < 14) throw new Error("Use a strong password of at least 14 characters.");
  props_().setProperty("ADMIN_PASSWORD_HASH", digest_(String(password)));
  Logger.log("Administrator password hash saved. Do not share the password.");
}
function digest_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));
}
function validateParticipant_(p) {
  if (!p || typeof p !== "object") throw new Error("Participant details are missing.");
  const required = ["fullName","phone","gender","dob","email","bloodGroup","shirtSize","street","city","state","pin","emergencyRelationship","emergencyName","emergencyPhone"];
  required.forEach(k => { if (!String(p[k] || "").trim()) throw new Error("Missing required field: " + k); });
  if (!/^[\p{L}\p{M} .'-]{2,100}$/u.test(p.fullName)) throw new Error("Enter a valid participant name (letters only, English or Tamil).");
  if (!/^[\p{L}\p{M} .'-]{2,100}$/u.test(p.emergencyName)) throw new Error("Enter a valid emergency contact name.");
  if (p.street.length>200 || p.city.length>80 || p.state.length>80 || p.email.length>120) throw new Error("One of the address or email fields is too long.");
  if (!/^[6-9]\d{9}$/.test(p.phone)) throw new Error("Enter a valid 10-digit Indian mobile number.");
  if (!/^[6-9]\d{9}$/.test(p.emergencyPhone)) throw new Error("Enter a valid emergency contact number.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new Error("Enter a valid email address.");
  if (!/^\d{6}$/.test(p.pin)) throw new Error("Enter a valid 6-digit PIN code.");
  if (["Male","Female"].indexOf(p.gender)<0) throw new Error("Invalid gender.");
  if (["A+","A-","B+","B-","AB+","AB-","O+","O-"].indexOf(p.bloodGroup)<0) throw new Error("Invalid blood group.");
  if (["XS","S","M","L","XL","XXL"].indexOf(p.shirtSize)<0) throw new Error("Invalid T-shirt size.");
  if (["Parents","Friends","Coach"].indexOf(p.emergencyRelationship)<0) throw new Error("Invalid emergency relationship.");
  if (p.declaration1 !== true || p.declaration2 !== true || p.privacyConsent !== true) throw new Error("All declarations and privacy consent are required.");
  const dob = parseDob_(p.dob);
  const age = ageOn_(p.dob);
  if (age < 5) throw new Error("Not eligible. Minimum age is 5 years on 03/01/2027 (" + p.fullName + ").");
  const category = categoryFor_(p.gender, age);
  if (!category || !CFG.CATEGORIES[category]) throw new Error("Invalid category.");
  return {dob:dob,age:age,category:category};
}
function parseDob_(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (!m) throw new Error("Invalid date of birth.");
  const y=Number(m[1]), mo=Number(m[2]), d=Number(m[3]), E=CFG.EVENT_YMD;
  const dt = new Date(y,mo-1,d);
  if (dt.getFullYear()!==y || dt.getMonth()!==mo-1 || dt.getDate()!==d) throw new Error("Invalid date of birth.");
  if (y<1920 || y>E.y || (y===E.y && (mo>E.m || (mo===E.m && d>=E.d)))) throw new Error("Invalid date of birth.");
  return dt;
}
// Age on the event day from the plain yyyy-mm-dd text (no Date objects, so the script time zone cannot shift it).
function ageOn_(dobText) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dobText)), E=CFG.EVENT_YMD;
  const y=Number(m[1]), mo=Number(m[2]), d=Number(m[3]);
  let age = E.y - y;
  if (E.m<mo || (E.m===mo && E.d<d)) age--;
  return age;
}
function categoryFor_(gender, age) {
  if (age>=5 && age<=14) return gender==="Male" ? "Under-14 Boys – 3 KM" : "Under-14 Girls – 3 KM";
  if (age>=15) return gender==="Male" ? "Open Male – 5 KM" : "Open Female – 5 KM";
  return "";
}
// Make sure every field is a trimmed string (booleans stay booleans) and stop spreadsheet formula injection.
function normalize_(p) {
  const out={};
  Object.keys(p||{}).forEach(k=>{ out[k]=(typeof p[k]==="boolean")?p[k]:String(p[k]==null?"":p[k]).trim(); });
  return out;
}
function safe_(v) { v=String(v); return /^[=+\-@\t\r]/.test(v) ? "'"+v : v; }
function looksLikeImage_(bytes,mime) {
  const b=bytes.map(x=>x&255);
  if (mime==="image/jpeg") return b[0]===0xFF && b[1]===0xD8;
  if (mime==="image/png")  return b[0]===0x89 && b[1]===0x50 && b[2]===0x4E && b[3]===0x47;
  if (mime==="image/webp") return b[0]===0x52 && b[1]===0x49 && b[2]===0x46 && b[3]===0x46 && b[8]===0x57 && b[9]===0x45 && b[10]===0x42 && b[11]===0x50;
  return false;
}
function personKey_(name,dobYmd) { return String(name).trim().toLowerCase().replace(/\s+/g," ")+"|"+dobYmd; }
function submitRegistration_(body) {
  const now = new Date();
  if (now < CFG.REG_OPEN) throw new Error("Registration has not opened yet. It opens on 28 November 2026.");
  if (now > CFG.REG_CLOSE) throw new Error("Registration is closed. It ended on 27 December 2026 at 11:59 PM.");
  const list = Array.isArray(body.participants) ? body.participants.map(normalize_) : null;
  if (!Array.isArray(list) || list.length < 1 || list.length > CFG.MAX_GROUP) throw new Error("Add between 1 and " + CFG.MAX_GROUP + " participants.");
  const utr = String(body.utr || "").trim();
  if (!/^\d{12}$/.test(utr)) throw new Error("UTR / Transaction ID must be exactly 12 digits.");
  if (!list.every(p=>p && typeof p==="object")) throw new Error("Participant details are missing.");
  const total = CFG.FEE * list.length;
  if (Number(body.amount) !== total) throw new Error("Amount must be ₹" + total + " for " + list.length + " participant(s).");
  const validated = list.map(validateParticipant_);
  const seen = {};
  list.forEach(p => { const k = personKey_(p.fullName,p.dob); if (seen[k]) throw new Error("Duplicate participant: " + p.fullName); seen[k] = true; });
  const shot = body.screenshot;
  if (!shot || !shot.base64 || !shot.name || !shot.mimeType) throw new Error("Payment screenshot is required.");
  if (["image/jpeg","image/png","image/webp"].indexOf(shot.mimeType) < 0) throw new Error("Unsupported screenshot format.");
  const bytes = Utilities.base64Decode(shot.base64);
  if (bytes.length > 4*1024*1024) throw new Error("Screenshot exceeds 4 MB.");
  if (!looksLikeImage_(bytes,shot.mimeType)) throw new Error("The payment screenshot is not a valid image file.");
  const lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch(busy) { throw new Error("The server is busy with other registrations. Please wait a few seconds and press Submit again."); }
  let file, sheet;
  const regs = [];
  try {
    sheet = ss_().getSheetByName(CFG.MASTER);
    if (!sheet) throw new Error("Run setupWorkbook() before accepting registrations.");
    const last = sheet.getLastRow();
    if (last >= 2) {
      const utrs = sheet.getRange(2,19,last-1,1).getDisplayValues().flat().map(x => String(x).trim());
      if (utrs.indexOf(utr) >= 0) throw new Error("This UTR / transaction ID has already been submitted.");
      // Same person (name + date of birth) already registered and not rejected -> block double registration.
      const tz=Session.getScriptTimeZone(), data=sheet.getRange(2,1,last-1,24).getValues(), taken={};
      data.forEach(r=>{ if(String(r[23]).toUpperCase()!=="REJECTED") taken[personKey_(r[2], r[8] instanceof Date?Utilities.formatDate(r[8],tz,"yyyy-MM-dd"):String(r[8]))]=r[0]; });
      list.forEach(p=>{ const k=personKey_(p.fullName,p.dob); if(taken[k]) throw new Error(p.fullName+" is already registered ("+taken[k]+"). Contact the organisers if this is a mistake."); });
    }
    const folderId = props_().getProperty("PAYMENT_FOLDER_ID");
    if (!folderId) throw new Error("PAYMENT_FOLDER_ID is not configured.");
    const first = nextRegistrationNumber_(sheet);
    const firstNo = Number(first.replace("FETC",""));
    const folder = DriveApp.getFolderById(folderId);
    const safeName = first + "_" + String(shot.name).replace(/[^A-Za-z0-9._-]/g,"_").slice(0,80);
    file = folder.createFile(Utilities.newBlob(bytes, shot.mimeType, safeName));
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    try { const admins=adminEmails_(); if (admins.length) file.addViewers(admins); } catch(shareErr) { console.error("Could not share proof with admins: "+shareErr); }
    const timestamp = new Date();
    list.forEach((p,i) => {
      const reg = "FETC" + String(firstNo + i).padStart(4,"0"), v = validated[i];
      sheet.appendRow([reg,timestamp,safe_(p.fullName),p.phone,p.emergencyRelationship,safe_(p.emergencyName),p.emergencyPhone,
        p.gender,v.dob,v.age,p.shirtSize,v.category,p.email,p.bloodGroup,safe_(p.street),safe_(p.city),safe_(p.state),p.pin,
        utr,"YES","YES","",file.getUrl(),"PENDING"]);
      regs.push({registrationNumber:reg,fullName:p.fullName,category:v.category});
    });
    SpreadsheetApp.flush();   // report tabs use live formulas, so no rebuild is needed here
  } catch(err) {
    if (file && !regs.length) { try { file.setTrashed(true); } catch(ignore) {} }
    throw err;
  } finally {
    lock.releaseLock();
  }
  list.forEach((p,i) => {
    try { sendConfirmation_(p, validated[i], regs[i].registrationNumber, file.getUrl(), utr, list.length); }
    catch(mailErr) { console.error("Confirmation email failed for " + regs[i].registrationNumber + ": " + mailErr); }
  });
  return {registrations:regs,total:total,paymentStatus:"PENDING",whatsapp:CFG.WHATSAPP};
}
function nextRegistrationNumber_(sheet) {
  const last=sheet.getLastRow();
  let max=0;
  if(last>=2) sheet.getRange(2,1,last-1,1).getDisplayValues().flat().forEach(v=>{
    const m=/^FETC(\d+)$/.exec(v); if(m) max=Math.max(max,Number(m[1]));
  });
  return "FETC"+String(max+1).padStart(4,"0");
}
function sendConfirmation_(p,v,reg,fileUrl,utr,groupSize) {
  const subject="FIRE EAGLES MARATHON – Registration Confirmation";
  const body=[
    "Thank you for registering for the FIRE EAGLES TAEKWONDO CLUB 1ST EDITION MARATHON TRICHY.",
    "Your registration has been received successfully. Your payment is awaiting verification.",
    "Please save your registration number and show your confirmation when collecting your BIB number.",
    "We look forward to seeing you at the starting line!","",
    "Registration Number: "+reg,"Full Name: "+p.fullName,"Phone Number: "+p.phone,"Gender: "+p.gender,
    "Date of Birth: "+p.dob,"Calculated Age: "+v.age,"Marathon Category: "+v.category,"Email Address: "+p.email,
    "T-Shirt Size: "+p.shirtSize,"Blood Group: "+p.bloodGroup,
    "Address: "+p.street+", "+p.city+", "+p.state+" – "+p.pin,
    "Emergency Contact Relationship: "+p.emergencyRelationship,"Emergency Contact Name: "+p.emergencyName,
    "Emergency Contact Number: "+p.emergencyPhone,
    "Registration Fee: ₹"+CFG.FEE+(groupSize>1?" (this payment covers "+groupSize+" participants, total ₹"+(CFG.FEE*groupSize)+")":""),
    "UTR / Transaction ID: "+utr,
    "Payment Screenshot: "+fileUrl,
    "Payment Verification Status: PENDING VERIFICATION",
    "BIB எண் பெற: போட்டி நாளன்று பணம் செலுத்திய screenshot-ஐக் காட்டி BIB Number வாங்கிக் கொள்ளவும்.",
    "உங்கள் கட்டணம் சரிபார்க்கப்பட்ட பின்னரே BIB வழங்கப்படும்.",
    "WhatsApp Group: "+CFG.WHATSAPP,"Event: "+CFG.EVENT_LABEL,"Venue: "+CFG.VENUE
  ].join("\n");
  MailApp.sendEmail({to:p.email,subject:subject,body:body,name:"FIRE EAGLES TAEKWONDO CLUB"});
}
function adminEmails_() {
  return String(props_().getProperty("ADMIN_EMAILS")||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean);
}
function adminLogin_(email,password) {
  const expected=props_().getProperty("ADMIN_PASSWORD_HASH"), allowed=adminEmails_();
  if (!expected || !allowed.length) throw new Error("Administrator access has not been configured.");
  const mail=String(email||"").trim().toLowerCase(), cache=CacheService.getScriptCache(), failKey="adminfail_"+digest_(mail||"none");
  const fails=Number(cache.get(failKey)||0);
  if (fails>=5) throw new Error("Too many failed attempts. Try again in 15 minutes.");
  if (allowed.indexOf(mail)<0 || digest_(String(password||""))!==expected) {
    cache.put(failKey,String(fails+1),900);
    throw new Error("Invalid email or password.");
  }
  cache.remove(failKey);
  const token=Utilities.getUuid()+Utilities.getUuid();
  cache.put("admin_"+digest_(token), mail, 21600);
  return {token:token,expiresInSeconds:21600};
}
function requireAdmin_(token) {
  const mail=token?CacheService.getScriptCache().get("admin_"+digest_(String(token))):null;
  if (!mail || adminEmails_().indexOf(mail)<0) throw new Error("Administrator session expired. Please sign in again.");
  return mail;
}
function adminList_() {
  const sh=ss_().getSheetByName(CFG.MASTER), values=sh.getDataRange().getValues();
  const regs=[];
  for(let i=1;i<values.length;i++) {
    const r=values[i];
    regs.push({registrationNumber:r[0],timestamp:r[1] instanceof Date?r[1].toISOString():r[1],fullName:r[2],phone:r[3],emergencyRelationship:r[4],emergencyName:r[5],emergencyPhone:r[6],gender:r[7],dob:r[8] instanceof Date?Utilities.formatDate(r[8],Session.getScriptTimeZone(),"yyyy-MM-dd"):r[8],age:r[9],shirtSize:r[10],category:r[11],email:r[12],bloodGroup:r[13],utr:String(r[18]),bibNumber:r[21],screenshotUrl:r[22],paymentStatus:r[23]});
  }
  const statuses=regs.map(x=>String(x.paymentStatus).toUpperCase());
  return {registrations:regs.reverse(),stats:{total:regs.length,verified:statuses.filter(x=>x==="VERIFIED").length,pending:statuses.filter(x=>x==="PENDING").length,rejected:statuses.filter(x=>x==="REJECTED").length}};
}
// ---------- payment status, BIB numbers and category tabs ----------
var STATUS_LIST=["PENDING","VERIFIED","REJECTED"];
// Adds the clickable Verified / Pending / Rejected dropdown (with colours) to the "Verified" column. Safe to run any time.
function applyStatusDropdown() {
  const m=ss_().getSheetByName(CFG.MASTER);
  if(m.getMaxRows()<3000) m.insertRowsAfter(m.getMaxRows(),3000-m.getMaxRows());
  const rng=m.getRange(2,24,m.getMaxRows()-1,1);
  rng.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUS_LIST,true).setAllowInvalid(false).setHelpText("Choose PENDING, VERIFIED or REJECTED").build());
  const colours={VERIFIED:["#d9f2e0","#146c2e"],PENDING:["#fff1d6","#8a5a00"],REJECTED:["#fde0dd","#a31b12"]};
  m.setConditionalFormatRules(STATUS_LIST.map(k=>SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(k).setBackground(colours[k][0]).setFontColor(colours[k][1]).setRanges([rng]).build()));
}
// Run ONCE from the editor: adds the dropdown and the trigger that assigns BIBs when you pick VERIFIED in the sheet.
function installTools() {
  ScriptApp.getProjectTriggers().forEach(t=>{ if(t.getHandlerFunction()==="onStatusEdit") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("onStatusEdit").forSpreadsheet(ss_()).onEdit().create();
  applyStatusDropdown();
  fixBibsAndCategories();
  Logger.log("Done: dropdown added, BIB trigger installed, existing BIBs and category tabs repaired.");
}
function onOpen() {
  try { SpreadsheetApp.getUi().createMenu("FIRE EAGLES").addItem("Assign missing BIBs & refresh category tabs","fixBibsAndCategories").addItem("Refresh Verified dropdown","applyStatusDropdown").addToUi(); } catch(e) {}
}
// Fills the Category cell from gender + age if it is empty/wrong, so BIBs can always be calculated.
function ensureCategory_(sh,row) {
  let category=String(sh.getRange(row,12).getValue()).trim();
  if(CFG.CATEGORIES[category]) return category;
  const gender=String(sh.getRange(row,8).getValue()).trim();
  let age=Number(sh.getRange(row,10).getValue());
  if(!(age>=5)) { const d=sh.getRange(row,9).getValue(); if(d instanceof Date) age=ageOn_(Utilities.formatDate(d,Session.getScriptTimeZone(),"yyyy-MM-dd")); }
  category=categoryFor_(gender,age);
  if(!CFG.CATEGORIES[category]) throw new Error("Row "+row+": category could not be worked out (check Gender and Age).");
  sh.getRange(row,12).setValue(category);
  return category;
}
// Next BIB for a category = highest BIB already given in the MASTER sheet for that category + 1 (BIBs are never reused).
function nextBib_(sh,categoryName,cat) {
  const last=sh.getLastRow(); let max=cat.start-1;
  if(last>=2) sh.getRange(2,1,last-1,24).getValues().forEach(r=>{
    if(String(r[11]).trim()!==categoryName) return;
    const m=new RegExp("^"+cat.prefix+"(\\d+)$").exec(String(r[21]).trim()); if(m) max=Math.max(max,Number(m[1]));
  });
  return cat.prefix+String(max+1);
}
// Gives the row a BIB (keeps the existing one if it already has it). Caller must hold the script lock.
function assignBib_(sh,row) {
  const existing=String(sh.getRange(row,22).getValue()).trim();
  if(existing) return existing;
  const categoryName=ensureCategory_(sh,row), bib=nextBib_(sh,categoryName,CFG.CATEGORIES[categoryName]);
  sh.getRange(row,22).setValue(bib);
  SpreadsheetApp.flush();
  return bib;
}
// Rebuilds the four category tabs from MASTER: only VERIFIED people, in BIB order.
function syncCategorySheets_() {
  const ss=ss_(), master=ss.getSheetByName(CFG.MASTER), last=master.getLastRow();
  const data=last>=2?master.getRange(2,1,last-1,24).getValues():[];
  Object.keys(CFG.CATEGORIES).forEach(name=>{
    const cat=CFG.CATEGORIES[name], sh=ss.getSheetByName(cat.sheet);
    const rows=data.filter(r=>String(r[11]).trim()===name && String(r[23]).trim().toUpperCase()==="VERIFIED" && String(r[21]).trim())
      .sort((a,b)=>Number(String(a[21]).replace(/\D/g,""))-Number(String(b[21]).replace(/\D/g,"")))
      .map((r,i)=>[i+1,r[0],r[2],String(r[21]).trim(),r[3],r[6]]);
    if(sh.getLastRow()>=2) sh.getRange(2,1,sh.getLastRow()-1,CATEGORY_HEADERS.length).clearContent();
    if(rows.length) sh.getRange(2,1,rows.length,CATEGORY_HEADERS.length).setValues(rows);
  });
  SpreadsheetApp.flush();
}
// Menu: repairs existing data (gives BIBs to VERIFIED rows that have none, fixes categories, rebuilds the tabs).
function fixBibsAndCategories() {
  const lock=LockService.getScriptLock(); lock.waitLock(30000);
  let given=0;
  try {
    const sh=ss_().getSheetByName(CFG.MASTER), last=sh.getLastRow();
    for(let row=2;row<=last;row++) {
      if(!String(sh.getRange(row,1).getValue()).trim()) continue;
      try { ensureCategory_(sh,row); } catch(e) { console.error(e); continue; }
      if(String(sh.getRange(row,24).getValue()).trim().toUpperCase()==="VERIFIED" && !String(sh.getRange(row,22).getValue()).trim()) { assignBib_(sh,row); given++; }
    }
    syncCategorySheets_();
  } finally { lock.releaseLock(); }
  try { SpreadsheetApp.getActive().toast("BIBs given: "+given+". Category tabs refreshed.","FIRE EAGLES",6); } catch(e) {}
}
// Installed trigger: runs when someone changes the Verified column by hand in the sheet.
function onStatusEdit(e) {
  if(!e || !e.range) return;
  const sh=e.range.getSheet();
  if(sh.getName()!==CFG.MASTER) return;
  const c1=e.range.getColumn(), c2=c1+e.range.getNumColumns()-1;
  if(c1>24 || c2<24) return;
  const r1=Math.max(2,e.range.getRow()), r2=e.range.getRow()+e.range.getNumRows()-1;
  if(r2<r1) return;
  const lock=LockService.getScriptLock();
  try { lock.waitLock(30000); } catch(busy) { return; }
  const notify=[];
  try {
    for(let row=r1;row<=r2;row++) {
      if(!String(sh.getRange(row,1).getValue()).trim()) continue;
      const status=String(sh.getRange(row,24).getValue()).trim().toUpperCase();
      const changed=(e.oldValue===undefined) || String(e.oldValue).trim().toUpperCase()!==status;
      if(status==="VERIFIED") {
        const had=String(sh.getRange(row,22).getValue()).trim();
        try { assignBib_(sh,row); } catch(err) { console.error(err); try{SpreadsheetApp.getActive().toast(String(err.message),"FIRE EAGLES",8);}catch(x){} continue; }
        if(!had || changed) notify.push([row,"VERIFIED"]);
      } else if(status==="REJECTED" && changed) notify.push([row,"REJECTED"]);
    }
    syncCategorySheets_();
  } finally { lock.releaseLock(); }
  notify.forEach(n=>notifyStatus_(sh,n[0],n[1]));
}
// Applies a status to one row from the admin page. Caller must hold the script lock.
function applyStatus_(ss,sh,row,status) {
  const current=String(sh.getRange(row,24).getValue()).toUpperCase();
  if(current==="VERIFIED" && status!=="VERIFIED") throw new Error("A verified payment cannot be changed from this screen. Contact the system owner for correction.");
  if(current==="REJECTED" && status==="VERIFIED") throw new Error("Rejected payment requires organiser review outside this workflow.");
  if(current!=="PENDING") throw new Error("Only pending registrations can be updated.");
  if(status==="VERIFIED") assignBib_(sh,row);
  sh.getRange(row,24).setValue(status);
  SpreadsheetApp.flush();
}
// Status e-mail. The BIB number is intentionally NOT sent by e-mail.
function notifyStatus_(sh,row,status) {
  try {
    const reg=sh.getRange(row,1).getValue(), email=sh.getRange(row,13).getValue(), name=sh.getRange(row,3).getValue();
    const text = status==="VERIFIED"
      ? "Your payment has been verified successfully.\n\nBIB எண் பெற: போட்டி நாளன்று பணம் செலுத்திய screenshot-ஐக் காட்டி BIB Number வாங்கிக் கொள்ளவும்.\nஉங்கள் கட்டணம் சரிபார்க்கப்பட்ட பின்னரே BIB வழங்கப்படும்."
      : "Your payment could not be verified. Please contact the event organisers with your registration number.";
    MailApp.sendEmail({to:email,subject:"FIRE EAGLES MARATHON – Payment "+status,body:"Hello "+name+",\n\nRegistration number: "+reg+"\n"+text+"\n\nFIRE EAGLES TAEKWONDO CLUB",name:"FIRE EAGLES TAEKWONDO CLUB"});
  } catch(e) { console.error("Status email failed: "+e); }
}
function adminUpdatePayment_(reg,status) {
  if(["VERIFIED","REJECTED"].indexOf(status)<0) throw new Error("Invalid payment status.");
  const lock=LockService.getScriptLock();try{lock.waitLock(30000);}catch(busy){throw new Error("Server busy, try again in a few seconds.");}
  try {
    const ss=ss_(), sh=ss.getSheetByName(CFG.MASTER), last=sh.getLastRow();
    if(last<2) throw new Error("No registrations found.");
    const index=sh.getRange(2,1,last-1,1).getDisplayValues().flat().indexOf(reg);
    if(index<0) throw new Error("Registration not found.");
    const row=index+2;
    applyStatus_(ss,sh,row,status);
    syncCategorySheets_();
    notifyStatus_(sh,row,status);
    return {registrationNumber:reg,status:status,bibNumber:sh.getRange(row,22).getValue()};
  } finally {lock.releaseLock();}
}
// One payment (same UTR) can cover several participants: update every pending row for that UTR.
function adminUpdateGroup_(utr,status) {
  if(["VERIFIED","REJECTED"].indexOf(status)<0) throw new Error("Invalid payment status.");
  utr=String(utr||"").trim();
  if(!/^\d{12}$/.test(utr)) throw new Error("Invalid UTR.");
  const lock=LockService.getScriptLock();try{lock.waitLock(30000);}catch(busy){throw new Error("Server busy, try again in a few seconds.");}
  try {
    const ss=ss_(), sh=ss.getSheetByName(CFG.MASTER), last=sh.getLastRow();
    if(last<2) throw new Error("No registrations found.");
    const utrs=sh.getRange(2,19,last-1,1).getDisplayValues().flat().map(x=>String(x).trim());
    const statuses=sh.getRange(2,24,last-1,1).getValues().flat().map(x=>String(x).toUpperCase());
    const rows=[];utrs.forEach((u,i)=>{ if(u===utr && statuses[i]==="PENDING") rows.push(i+2); });
    if(!rows.length) throw new Error("No pending registrations found for this UTR.");
    rows.forEach(r=>applyStatus_(ss,sh,r,status));
    syncCategorySheets_();
    rows.forEach(r=>notifyStatus_(sh,r,status));
    return {utr:utr,status:status,updated:rows.length};
  } finally {lock.releaseLock();}
}
function buildReports_() {
  const ss=ss_(), master=ss.getSheetByName(CFG.MASTER);
  if(!master) return;
  const shirt=ss.getSheetByName("T-SHIRT SIZE REPORT");shirt.clear();
  shirt.getRange(1,1,1,4).setValues([["T-Shirt Size","Male Count","Female Count","Overall Total"]]);styleHeader_(shirt,4);
  const sizes=["XS","S","M","L","XL","XXL"];
  sizes.forEach((s,i)=>{
    const r=i+2;shirt.getRange(r,1).setValue(s);
    shirt.getRange(r,2).setFormula(`=COUNTIFS('${CFG.MASTER}'!K:K,A${r},'${CFG.MASTER}'!H:H,"Male",'${CFG.MASTER}'!X:X,"VERIFIED")`);
    shirt.getRange(r,3).setFormula(`=COUNTIFS('${CFG.MASTER}'!K:K,A${r},'${CFG.MASTER}'!H:H,"Female",'${CFG.MASTER}'!X:X,"VERIFIED")`);
    shirt.getRange(r,4).setFormula(`=B${r}+C${r}`);
  });
  shirt.getRange(8,1,1,4).setValues([["GRAND TOTAL","","",""]]);
  shirt.getRange("B8").setFormula("=SUM(B2:B7)");shirt.getRange("C8").setFormula("=SUM(C2:C7)");shirt.getRange("D8").setFormula("=SUM(D2:D7)");shirt.setFrozenRows(1);
  const pay=ss.getSheetByName("PAYMENT REPORT");pay.clear();
  pay.getRange(1,1,1,6).setValues([["Category","Male Count","Male Total (₹)","Female Count","Female Total (₹)","Total Registrations / Grand Total (₹)"]]);styleHeader_(pay,6);
  const cats=Object.keys(CFG.CATEGORIES);
  cats.forEach((cat,i)=>{
    const r=i+2;pay.getRange(r,1).setValue(cat);
    pay.getRange(r,2).setFormula(`=COUNTIFS('${CFG.MASTER}'!L:L,A${r},'${CFG.MASTER}'!H:H,"Male",'${CFG.MASTER}'!X:X,"VERIFIED")`);
    pay.getRange(r,3).setFormula(`=B${r}*${CFG.FEE}`);
    pay.getRange(r,4).setFormula(`=COUNTIFS('${CFG.MASTER}'!L:L,A${r},'${CFG.MASTER}'!H:H,"Female",'${CFG.MASTER}'!X:X,"VERIFIED")`);
    pay.getRange(r,5).setFormula(`=D${r}*${CFG.FEE}`);
    pay.getRange(r,6).setFormula(`=B${r}+D${r}`);
  });
  pay.getRange(6,1,1,6).setValues([["மொத்தம் (Total)","","","","",""]]);
  pay.getRange("B6").setFormula("=SUM(B2:B5)");pay.getRange("C6").setFormula("=SUM(C2:C5)");
  pay.getRange("D6").setFormula("=SUM(D2:D5)");pay.getRange("E6").setFormula("=SUM(E2:E5)");
  pay.getRange("F6").setFormula("=(B6+D6)*"+CFG.FEE);pay.setFrozenRows(1);
}
