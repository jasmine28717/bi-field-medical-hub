/**
 * BI Field Medical & Zongertinib Pre-Launch Hub — Secure JSON API Backend (v2.0)
 * Bound to your private Google Sheet (BI Field Medical & Zongertinib Pre-Launch Hub).
 *
 * SETUP (1 minute):
 * 1. Change ACCESS_PIN below to your own private passcode (e.g. "BI2026!#99").
 * 2. Deploy -> New deployment -> Web app:
 *    - Execute as: Me (我自己)
 *    - Who has access: Anyone (任何人 — required for cross-origin mobile PWA fetch;
 *      every single request is strictly protected by ACCESS_PIN below!)
 * 3. Copy the Web App URL and paste it + your ACCESS_PIN into the mobile PWA ⚙️ Settings.
 */

const ACCESS_PIN = 'CHANGE_ME_TO_YOUR_PIN';
const PHOTO_FOLDER_NAME = 'BI_Field_Medical_Photos';

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized_(pin) {
  if (!ACCESS_PIN || ACCESS_PIN === 'CHANGE_ME_TO_YOUR_PIN') {
    return false; // Refuse requests until user sets a real PIN
  }
  return String(pin || '') === String(ACCESS_PIN);
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  if (!isAuthorized_(params.pin)) {
    return jsonOut_({
      ok: false,
      error: ACCESS_PIN === 'CHANGE_ME_TO_YOUR_PIN'
        ? '請先在 Apps Script 的 Code.gs 設定你的 ACCESS_PIN 並重新部署'
        : 'Unauthorized: 存取密碼 (PIN) 錯誤'
    });
  }

  const action = params.action || 'getHubData';
  try {
    if (action === 'ping') {
      return jsonOut_({ ok: true, message: 'Connected', serverTime: new Date().toISOString() });
    }
    if (action === 'getHubData') {
      return jsonOut_({ ok: true, data: getHubData_() });
    }
    return jsonOut_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    if (!isAuthorized_(body.pin)) {
      return jsonOut_({ ok: false, error: 'Unauthorized: 存取密碼 (PIN) 錯誤' });
    }

    const action = body.action;
    const payload = body.payload || {};

    if (action === 'addRawCapture') {
      return jsonOut_(addRawCapture_(payload));
    }
    if (action === 'addCustomTag') {
      return jsonOut_(addCustomTag_(payload.tagName, payload.category));
    }
    if (action === 'markInsightSubmitted') {
      return jsonOut_(markInsightSubmitted_(payload.insightId, payload.submitted));
    }
    if (action === 'updateObj1Hospital') {
      return jsonOut_(updateObj1Hospital_(payload));
    }
    if (action === 'updateObj2Report') {
      return jsonOut_(updateObj2Report_(payload));
    }

    return jsonOut_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message || String(err) });
  }
}

function getHubData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tags = sheetToObjects_(ss.getSheetByName('Tag_Bank'))
    .filter(t => String(t.Active).toLowerCase() !== 'no')
    .sort((a, b) => (Number(b.Mentions) || 0) - (Number(a.Mentions) || 0));

  return {
    rawCapture: sheetToObjects_(ss.getSheetByName('Raw_Capture')),
    insights: sheetToObjects_(ss.getSheetByName('Insights_Homework')),
    kols: sheetToObjects_(ss.getSheetByName('KOL_Tracker')),
    obj1Hospitals: sheetToObjects_(ss.getSheetByName('Obj1_Hospital_Testing')),
    obj2Reports: sheetToObjects_(ss.getSheetByName('Obj2_NGS_Reports')),
    connectDots: sheetToObjects_(ss.getSheetByName('Connect_Dots_MA_Plan')),
    tags: tags,
    sheetUrl: ss.getUrl(),
    lastLoaded: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm')
  };
}

function addRawCapture_(entry) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Raw_Capture');
  const lastRow = sheet.getLastRow();
  const nextNum = String(Math.max(lastRow, 1)).padStart(3, '0');
  const logId = 'LOG-' + nextNum;
  const dateStr = entry.date || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const hcpName = (entry.hcpName || '').trim();
  const recordType = entry.recordType || 'KOL Visit';

  let hospital = (entry.hospital || '').trim();
  if (recordType === 'KOL Visit' && !hospital && hcpName) {
    hospital = lookupHospitalByHcp_(ss, hcpName) || '';
  }

  const photoUrls = [];
  if (entry.photos && entry.photos.length > 0) {
    const folder = getOrCreatePhotoFolder_();
    entry.photos.forEach((p, idx) => {
      if (!p || !p.base64) return;
      const mime = p.mimeType || 'image/jpeg';
      const ext = mime.indexOf('png') >= 0 ? 'png' : 'jpg';
      const safeHcp = (hcpName || recordType).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24);
      const fileName = dateStr + '_' + logId + '_' + safeHcp + '_' + (idx + 1) + '.' + ext;
      const bytes = Utilities.base64Decode(p.base64);
      const blob = Utilities.newBlob(bytes, mime, fileName);
      const file = folder.createFile(blob);
      photoUrls.push(file.getUrl());
    });
  }

  const rawNote = (entry.rawNote || '').trim();

  sheet.appendRow([
    logId,
    dateStr,
    recordType,
    hcpName,
    hospital,
    entry.productPriority || '1. Zongertinib (Lung)',
    rawNote,
    'Pending',
    photoUrls.join('\n')
  ]);

  bumpMentionedTags_(ss, rawNote, dateStr);

  return { ok: true, logId: logId, photoCount: photoUrls.length, autoHospital: hospital };
}

function addCustomTag_(tagName, category) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Tag_Bank');
  if (!sheet) {
    sheet = ss.insertSheet('Tag_Bank');
    sheet.appendRow(['Tag_Name', 'Category', 'Mentions', 'Active', 'Last_Used']);
  }
  let cleanTag = String(tagName || '').trim();
  if (!cleanTag) return { ok: false, error: 'Empty tag' };
  if (cleanTag.charAt(0) !== '#') cleanTag = '#' + cleanTag;

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === cleanTag.toLowerCase()) {
      sheet.getRange(i + 1, 4).setValue('Yes');
      return { ok: true, tag: String(data[i][0]) };
    }
  }
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  sheet.appendRow([cleanTag, category || 'Field Emerging', 1, 'Yes', today]);
  return { ok: true, tag: cleanTag };
}

function lookupHospitalByHcp_(ss, hcpName) {
  const kolSheet = ss.getSheetByName('KOL_Tracker');
  if (!kolSheet) return '';
  const data = kolSheet.getDataRange().getValues();
  const target = hcpName.toLowerCase();
  for (let i = 1; i < data.length; i++) {
    const name = String(data[i][0] || '').trim().toLowerCase();
    if (name && (name === target || name.indexOf(target) >= 0 || target.indexOf(name) >= 0)) {
      return String(data[i][1] || '').trim();
    }
  }
  return '';
}

function bumpMentionedTags_(ss, text, dateStr) {
  const sheet = ss.getSheetByName('Tag_Bank');
  if (!sheet || !text) return;
  const data = sheet.getDataRange().getValues();
  const lowerText = text.toLowerCase();
  for (let i = 1; i < data.length; i++) {
    const tag = String(data[i][0] || '').trim();
    if (tag && lowerText.indexOf(tag.toLowerCase()) >= 0) {
      const cur = Number(data[i][2]) || 0;
      sheet.getRange(i + 1, 3).setValue(cur + 1);
      sheet.getRange(i + 1, 5).setValue(dateStr);
    }
  }
}

function getOrCreatePhotoFolder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(PHOTO_FOLDER_NAME);
}

function markInsightSubmitted_(insightId, submittedVal) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Insights_Homework');
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(insightId)) {
      sheet.getRange(i + 1, 10).setValue(submittedVal ? 'Yes' : 'No');
      return { ok: true };
    }
  }
  return { ok: false, error: 'Insight not found' };
}

function updateObj1Hospital_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Obj1_Hospital_Testing');
  const data = sheet.getDataRange().getValues();
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.Hospital_Name)) {
      sheet.getRange(i + 1, 4, 1, 8).setValues([[
        payload.MultiGene_NGS_Workflow || '',
        payload.Amoy_Status || 'Unknown',
        payload.HER2_IHC_Placement || 'Unknown',
        payload.Key_Barrier || '',
        payload.Improvement_Strategy || '',
        payload.Key_HCPs || '',
        payload.Audit_Status || 'In Progress',
        today
      ]]);
      return { ok: true };
    }
  }
  sheet.appendRow([
    payload.Hospital_Name,
    payload.Abbr || '',
    payload.Region || 'North',
    payload.MultiGene_NGS_Workflow || '',
    payload.Amoy_Status || 'Unknown',
    payload.HER2_IHC_Placement || 'Unknown',
    payload.Key_Barrier || '',
    payload.Improvement_Strategy || '',
    payload.Key_HCPs || '',
    payload.Audit_Status || 'In Progress',
    today
  ]);
  return { ok: true };
}

function updateObj2Report_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Obj2_NGS_Reports');
  const data = sheet.getDataRange().getValues();
  const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.Platform_Vendor)) {
      sheet.getRange(i + 1, 3, 1, 9).setValues([[
        payload.Used_At_Hospitals || '',
        payload.Report_Format_Notes || '',
        payload.Labels_TKD_vs_NonTKD || 'Unknown',
        payload.Lists_Zongertinib_HER2m || 'Unknown',
        payload.Currently_Listed_HER2_Drugs || '',
        payload.Sample_Report_Collected || 'No',
        payload.Next_Action_Owner || '',
        payload.Audit_Status || 'In Progress',
        today
      ]]);
      return { ok: true };
    }
  }
  sheet.appendRow([
    payload.Platform_Vendor,
    payload.Platform_Type || 'Commercial / LDT',
    payload.Used_At_Hospitals || '',
    payload.Report_Format_Notes || '',
    payload.Labels_TKD_vs_NonTKD || 'Unknown',
    payload.Lists_Zongertinib_HER2m || 'Unknown',
    payload.Currently_Listed_HER2_Drugs || '',
    payload.Sample_Report_Collected || 'No',
    payload.Next_Action_Owner || '',
    payload.Audit_Status || 'In Progress',
    today
  ]);
  return { ok: true };
}

function sheetToObjects_(sheet) {
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(cell => cell === '' || cell === null)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      const val = row[idx];
      obj[h] = (val instanceof Date)
        ? Utilities.formatDate(val, 'Asia/Taipei', 'yyyy-MM-dd')
        : String(val === null || val === undefined ? '' : val);
    });
    rows.push(obj);
  }
  return rows;
}
