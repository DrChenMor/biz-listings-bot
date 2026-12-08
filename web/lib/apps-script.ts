/**
 * The email copier that runs inside Tom's deals Google account, as Google Apps Script. The website serves it on the
 * Sources page so Tom can paste it in. It reads Gmail through the Gmail API, and its one change to Gmail is to add
 * drafts the deal buttons asked for: it never sends them, and never deletes, labels or marks any email. It writes into
 * the Communication doc and the business's Drive folder. Its helpers are tested in tests/apps-script.test.ts.
 */

export const MANIFEST = JSON.stringify({
  timeZone: "Australia/Perth",
  runtimeVersion: "V8",
  exceptionLogging: "STACKDRIVER",
  dependencies: { enabledAdvancedServices: [{ userSymbol: "Gmail", serviceId: "gmail", version: "v1" }] },
  oauthScopes: [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/documents",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp",
    "https://www.googleapis.com/auth/script.send_mail",
  ],
}, null, 2);

export const SCRIPT = String.raw`/**
 * Deal desk email copier.
 * Copies emails to and from each business's contacts into the business's Communication doc in Drive, saves their
 * attachments into the business's folder, and sends a copy to the Deal desk website for its Communication timeline.
 * It also puts the emails the Deal desk buttons write into Gmail's Drafts, in the right thread, for Tom to check and
 * send himself. It never sends them, and never deletes, labels or marks any email. The one email it sends is the
 * Deal desk morning update, to Tom himself.
 *
 * Setup, once: Project Settings > Script properties > add DEAL_DESK_URL and DEAL_DESK_KEY, then run setup().
 * Run setup() again after pasting a new version, so the timers match it.
 * Optional: DEAL_DESK_LABELS = Gmail labels to check for email from new senders, besides the inbox, separated by
 * commas (for example: Deals, Brokers/Leads). Email from saved contacts is found under any label already.
 */

function setup() {
  var mine = ['copyEmails', 'copyAllEmails', 'sendMorningEmail', 'makeDrafts'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (mine.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('copyEmails').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('copyAllEmails').timeBased().everyDays(1).atHour(6).create();
  ScriptApp.newTrigger('sendMorningEmail').timeBased().everyDays(1).atHour(7).create();
  ScriptApp.newTrigger('makeDrafts').timeBased().everyMinutes(5).create();
  copyAllEmails();
}

/** Every hour: only email since the last run, so it stays quick. */
function copyEmails() { copy_(false); }

/** Every morning at 6: everything from the last 120 days, so an email whose contact was added later still gets copied. */
function copyAllEmails() { copy_(true); }

/**
 * Gmail searches for email with the contacts (15 to a search), and for new email that may match a listing: in the
 * inbox's Primary tab, and under the labels in DEAL_DESK_LABELS.
 */
function queries_(contacts, window, unmatchedDays, labels) {
  var queries = [];
  for (var i = 0; i < contacts.length; i += 15) {
    var chunk = contacts.slice(i, i + 15).map(function (a) { return 'from:' + a + ' to:' + a + ' cc:' + a; });
    queries.push('{' + chunk.join(' ') + '} -in:drafts ' + window);
  }
  var recent = window.indexOf('after:') === 0 ? window : 'newer_than:' + unmatchedDays + 'd';
  queries.push('in:inbox category:primary -from:me -in:drafts ' + recent);
  (labels || []).forEach(function (name) {
    var label = labelSearch_(name);
    if (label) queries.push(label + ' -from:me -in:drafts ' + recent);
  });
  return queries;
}

/** Gmail's search name for a label: "Brokers/New leads" is label:brokers-new-leads. */
function labelSearch_(name) {
  var slug = String(name || '').trim().toLowerCase().replace(/[\s\/&()"]+/g, '-').replace(/^-+|-+$/g, '');
  return slug ? 'label:' + slug : '';
}

/** Google's "slow down" answers, as opposed to an email it can't hand over. */
function busy_(e) {
  return /quota|rate ?limit|too many|429/i.test(String(e && e.message || e));
}

/** A Gmail call that waits and tries again (10, 20, then 40 seconds) when Google says to slow down. */
function gmail_(call) {
  for (var wait = 10000; ; wait *= 2) {
    try { return call(); } catch (e) {
      if (!busy_(e) || wait > 40000) throw e;
      console.log('Gmail asked to slow down; waiting ' + wait / 1000 + ' seconds.');
      Utilities.sleep(wait);
    }
  }
}

/** The labels in DEAL_DESK_LABELS, split on commas. */
function labels_(props) {
  return String(props.getProperty('DEAL_DESK_LABELS') || '').split(',')
    .map(function (s) { return s.trim(); }).filter(function (s) { return s; });
}

function copy_(full) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { console.log('Another run is busy; skipped this one.'); return; }
  var copied = 0, unmatched = 0, skipped = 0, left = 0, problem = '';
  var props = PropertiesService.getScriptProperties();
  var started = Math.floor(Date.now() / 1000);
  // Apps Script stops a run at 6 minutes: stop reading at 4 and leave the rest for the next run.
  var deadline = Date.now() + 4 * 60 * 1000;
  var last = Number(props.getProperty('LAST_COPY') || 0);
  // A daily sweep that couldn't finish carries on in the next hourly run.
  if (props.getProperty('SWEEP_LEFT') === '1') full = true;
  try {
    var info = api_('get', '/api/mail');
    // An hour's overlap with the last run, so nothing slips between two runs.
    var window = !full && last ? 'after:' + (last - 3600) : 'newer_than:' + info.lookbackDays + 'd';
    var ids = {};
    queries_(info.contacts, window, info.unmatchedDays, labels_(props)).forEach(function (q) {
      var page;
      do {
        var found = gmail_(function () { return Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: page }); });
        (found.messages || []).forEach(function (m) { ids[m.id] = true; });
        page = found.nextPageToken;
      } while (page && Object.keys(ids).length < 3000);
    });

    // Emails the Deal desk already has aren't read again, so each run only reads what's new.
    var known = {};
    var listed = Object.keys(ids);
    for (var k = 0; k < listed.length; k += 1000) {
      api_('post', '/api/mail/known', { ids: listed.slice(k, k + 1000) }).known.forEach(function (id) { known[id] = true; });
    }
    var all = listed.filter(function (id) { return !known[id]; });
    console.log(listed.length + ' emails found, ' + all.length + ' new.');

    for (var start = 0; start < all.length; start += 20) {
      if (Date.now() > deadline) { left = all.length - start; break; }
      var slowed = false;
      var batch = all.slice(start, start + 20).map(function (id) {
        if (slowed) return null;
        // Drafts come back empty: they aren't emails Tom sent.
        try { return gmail_(function () { return read_(id); }); } catch (e) {
          // Google still saying slow down: stop here, and the next run carries on from this email.
          if (busy_(e)) { slowed = true; return null; }
          // One email Google can't hand over cleanly is skipped and counted, rather than stopping the whole run.
          skipped++; console.log('Skipped email ' + id + ': ' + e); return null;
        }
      }).filter(function (m) { return m; });
      if (slowed) { left = all.length - start - batch.length; }
      if (batch.length) {
        var reply = api_('post', '/api/mail', { messages: batch.map(function (m) { return m.summary; }) });
        reply.results.forEach(function (result) {
          if (result.unmatched) unmatched++;
          var message = batch.filter(function (m) { return m.summary.id === result.id; })[0];
          result.targets.forEach(function (target) {
            if (target.folder_id) {
              var folder = DriveApp.getFolderById(target.folder_id);
              appendToDoc_(folder, target.text);
              saveAttachments_(folder, message);
            }
            copied++;
          });
        });
      }
      if (slowed) break;
    }
  } catch (e) {
    problem = String(e && e.message || e);
  }
  // With emails left over, the next run looks back as far as this one did, so it picks them up.
  if (!problem && !left) props.setProperty('LAST_COPY', String(started));
  if (full) props.setProperty('SWEEP_LEFT', left || problem ? '1' : '0');
  if (left) console.log(left + ' emails left for the next run.');
  try { api_('post', '/api/mail/done', { copied: copied, unmatched: unmatched, skipped: skipped, left: left, error: problem, full: full }); } catch (ignored) {}
  lock.releaseLock();
  if (problem) throw new Error(problem);
}

/**
 * Every 5 minutes: puts the emails the Deal desk buttons wrote into Gmail's Drafts, in the business's email thread
 * when there is one. It never sends them: Tom reads each one and presses Send himself.
 */
function makeDrafts() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var queue = api_('get', '/api/drafts');
    (queue.drafts || []).forEach(function (d) {
      var result = { id: d.id };
      try {
        var last = d.thread_id ? lastInThread_(d.thread_id) : null;
        var raw = rawEmail_({
          to: d.to, subject: last ? replySubject_(last.subject) : d.subject, body: d.body,
          inReplyTo: last && last.messageId, references: last && last.references
        }, b64_);
        var message = { raw: Utilities.base64EncodeWebSafe(raw) };
        if (last) message.threadId = d.thread_id;
        var draft = Gmail.Users.Drafts.create({ message: message }, 'me');
        result.draft_id = draft.id;
        result.message_id = draft.message.id;
        result.thread_id = draft.message.threadId;
      } catch (e) {
        result.error = String(e && e.message || e).slice(0, 500);
        console.log('Draft ' + d.id + ' not made: ' + result.error);
      }
      api_('post', '/api/drafts/done', result);
    });
  } finally {
    lock.releaseLock();
  }
}

/** The thread's last real email (not a draft): its subject, and the ids a reply needs to stay in the thread. */
function lastInThread_(threadId) {
  var thread = Gmail.Users.Threads.get('me', threadId, { format: 'metadata', metadataHeaders: ['Subject', 'Message-ID', 'References'] });
  var sent = (thread.messages || []).filter(function (m) { return (m.labelIds || []).indexOf('DRAFT') < 0; });
  if (!sent.length) return null;
  var headers = {};
  (sent[sent.length - 1].payload.headers || []).forEach(function (h) { headers[h.name.toLowerCase()] = h.value; });
  return { subject: headers['subject'] || '', messageId: headers['message-id'] || '', references: headers['references'] || '' };
}

/** One "Re:" in front, however many the thread had. The website uses the same rule. */
function replySubject_(subject) {
  return ('Re: ' + String(subject || '').replace(/^(\s*re\s*:\s*)+/i, '').trim()).trim();
}

/** The email as Gmail wants it: plain text, with the subject and body encoded so any character survives. */
function rawEmail_(d, b64) {
  var head = [
    'To: ' + d.to.join(', '),
    'Subject: ' + (/^[\x20-\x7e]*$/.test(d.subject) ? d.subject : '=?UTF-8?B?' + b64(d.subject) + '?=')
  ];
  if (d.inReplyTo) {
    head.push('In-Reply-To: ' + d.inReplyTo);
    head.push('References: ' + (d.references ? d.references + ' ' : '') + d.inReplyTo);
  }
  head.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
  var body = b64(String(d.body).replace(/\r?\n/g, '\r\n')).replace(/(.{76})/g, '$1\r\n');
  return head.join('\r\n') + '\r\n\r\n' + body;
}

function b64_(text) {
  return Utilities.base64Encode(text, Utilities.Charset.UTF_8);
}

/** The Deal desk morning update, sent to Tom himself, and only when there's something new. Run it to see one now. */
function sendMorningEmail() {
  var digest = api_('get', '/api/digest');
  if (!digest.send) return;
  var me = Gmail.Users.getProfile('me').emailAddress;
  MailApp.sendEmail({ to: me, subject: digest.subject, htmlBody: digest.html, body: digest.text, name: 'Deal desk' });
}

/** One email, read through the Gmail API: its headers, plain text and attachment list. */
function read_(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  if ((m.labelIds || []).indexOf('DRAFT') >= 0) return null;
  var headers = {};
  (m.payload.headers || []).forEach(function (h) { headers[h.name.toLowerCase()] = h.value; });
  var plain = [], html = [], files = [];
  walk_(m.payload, plain, html, files);
  var body = plain.length ? plain.join('\n') : html.join('\n').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  return {
    id: m.id,
    files: files,
    summary: {
      id: m.id, threadId: m.threadId, date: new Date(Number(m.internalDate)).toISOString(),
      from: headers['from'] || '', to: headers['to'] || '', cc: headers['cc'] || '', subject: headers['subject'] || '',
      body: body, attachments: files.map(function (f) { return f.name; })
    }
  };
}

function walk_(part, plain, html, files) {
  if (part.filename && part.body && part.body.attachmentId) {
    files.push({ name: part.filename, type: part.mimeType, attachmentId: part.body.attachmentId });
  } else if (part.mimeType === 'text/plain' && part.body && part.body.data) {
    plain.push(decode_(part.body.data));
  } else if (part.mimeType === 'text/html' && part.body && part.body.data) {
    html.push(decode_(part.body.data));
  }
  (part.parts || []).forEach(function (p) { walk_(p, plain, html, files); });
}

/** Gmail API content arrives as web-safe base64, sometimes without its padding, or already as a list of bytes. */
function bytes_(data) {
  if (Array.isArray(data)) return data;
  var text = String(data || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  while (text.length % 4) text += '=';
  return Utilities.base64Decode(text);
}

function decode_(data) {
  return Utilities.newBlob(bytes_(data)).getDataAsString('UTF-8');
}

/** Adds the email to the bottom of the folder's Communication doc, making the doc if there isn't one. */
function appendToDoc_(folder, text) {
  var docs = folder.getFilesByName('Communication');
  var doc = null;
  while (docs.hasNext()) {
    var file = docs.next();
    if (file.getMimeType() === MimeType.GOOGLE_DOCS) { doc = DocumentApp.openById(file.getId()); break; }
  }
  if (!doc) {
    doc = DocumentApp.create('Communication');
    DriveApp.getFileById(doc.getId()).moveTo(folder);
  }
  var body = doc.getBody();
  var lines = text.split('\n');
  body.appendParagraph('');
  body.appendParagraph(lines[0]).setBold(true);
  body.appendParagraph(lines[1] || '').setItalic(true).setBold(false);
  lines.slice(2).forEach(function (line) { body.appendParagraph(line).setBold(false).setItalic(false); });
  doc.saveAndClose();
}

/** Saves the email's attachments into the folder, skipping any file name already there. */
function saveAttachments_(folder, message) {
  message.files.forEach(function (f) {
    if (folder.getFilesByName(f.name).hasNext()) return;
    var data = gmail_(function () { return Gmail.Users.Messages.Attachments.get('me', message.id, f.attachmentId).data; });
    folder.createFile(Utilities.newBlob(bytes_(data), f.type, f.name));
  });
}

function api_(method, path, payload) {
  var props = PropertiesService.getScriptProperties();
  var url = (props.getProperty('DEAL_DESK_URL') || '').replace(/\/$/, '');
  var key = props.getProperty('DEAL_DESK_KEY') || '';
  if (!url || !key) throw new Error('Add DEAL_DESK_URL and DEAL_DESK_KEY under Project Settings > Script properties.');
  var options = { method: method, headers: { 'x-deal-desk-key': key }, muteHttpExceptions: true };
  if (payload) { options.contentType = 'application/json'; options.payload = JSON.stringify(payload); }
  var response = UrlFetchApp.fetch(url + path, options);
  if (response.getResponseCode() >= 300) {
    throw new Error('Deal desk said ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 200));
  }
  return JSON.parse(response.getContentText());
}
`;
