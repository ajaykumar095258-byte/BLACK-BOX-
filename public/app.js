const messages = document.querySelector("#messages");
const form = document.querySelector("#chat-form");
const input = document.querySelector("#message");
const status = document.querySelector("#status");
const clearButton = document.querySelector("#clear-chat");
const sessionsSelect = document.querySelector("#chat-sessions");
const deleteSessionButton = document.querySelector("#delete-session");
let sessionId = null;

function actionButton(label, title, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "message-action";
  button.textContent = label;
  button.title = title;
  button.addEventListener("click", handler);
  return button;
}

function renderHistory(history) {
  messages.replaceChildren();
  history.forEach((entry, index) => {
    const item = document.createElement("article");
    item.className = "message " + entry.role;
    const label = document.createElement("span");
    label.className = "role";
    label.textContent = entry.role === "user" ? "YOU" : "BLACKBOX";
    const body = document.createElement("p");
    body.textContent = entry.content;
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.append(actionButton("Copy", "Copy message", async () => {
      try { await navigator.clipboard.writeText(entry.content); status.textContent = "Message copied"; }
      catch { status.textContent = "Clipboard permission unavailable"; }
    }));
    if (entry.role === "user" && sessionId) {
      actions.append(actionButton("Edit", "Edit and regenerate answer", async () => {
        const updated = window.prompt("Edit your message:", entry.content);
        if (updated === null || !updated.trim()) return;
        await updateMessage(index, updated.trim());
      }));
    }
    if (sessionId) {
      actions.append(actionButton("Delete", "Delete message", async () => {
        await removeMessage(index);
      }));
    }
    if (entry.role === "assistant" && sessionId && index === history.length - 1) {
      actions.append(actionButton("Regenerate", "Regenerate latest answer", async () => {
        await regenerateAnswer();
      }));
    }
    item.append(label, body, actions);
    messages.append(item);
  });
  messages.scrollTop = messages.scrollHeight;
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function refreshHistory() {
  if (!sessionId) return;
  const data = await request("/chat/" + encodeURIComponent(sessionId));
  renderHistory(data.history);
}

async function updateMessage(index, content) {
  try {
    const data = await request("/chat/" + encodeURIComponent(sessionId) + "/" + index, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content })
    });
    renderHistory(data.history);
    await loadSessions();
    status.textContent = "Message updated · answer regenerated";
  } catch (error) { status.textContent = error.message; }
}

async function removeMessage(index) {
  try {
    const data = await request("/chat/" + encodeURIComponent(sessionId) + "/" + index, { method: "DELETE" });
    renderHistory(data.history);
    await loadSessions();
    status.textContent = "Message deleted";
  } catch (error) { status.textContent = error.message; }
}

async function regenerateAnswer() {
  try {
    const data = await request("/chat/" + encodeURIComponent(sessionId) + "/regenerate", { method: "POST" });
    renderHistory(data.history);
    await loadSessions();
    status.textContent = "Latest answer regenerated";
  } catch (error) { status.textContent = error.message; }
}

async function loadSessions() {
  try {
    const data = await request("/chat");
    const selected = sessionId;
    sessionsSelect.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Recent chats";
    sessionsSelect.append(placeholder);
    data.sessions.forEach(session => {
      const option = document.createElement("option");
      option.value = session.sessionId;
      option.textContent = session.preview || "Conversation";
      sessionsSelect.append(option);
    });
    sessionsSelect.value = selected || "";
  } catch (error) { status.textContent = error.message; }
}

deleteSessionButton.addEventListener("click", async () => {
  if (!sessionId) { status.textContent = "Select a saved conversation first"; return; }
  if (!window.confirm("Delete this saved conversation permanently?")) return;
  const deleting = sessionId;
  try {
    await request("/chat/" + encodeURIComponent(deleting), { method: "DELETE" });
    sessionId = null;
    localStorage.removeItem("blackbox.sessionId");
    messages.replaceChildren();
    await loadSessions();
    const first = sessionsSelect.options[1];
    if (first) {
      sessionId = first.value;
      sessionsSelect.value = sessionId;
      localStorage.setItem("blackbox.sessionId", sessionId);
      await refreshHistory();
    }
    status.textContent = "Conversation deleted";
  } catch (error) { status.textContent = error.message; }
});

sessionsSelect.addEventListener("change", async () => {
  if (!sessionsSelect.value) return;
  sessionId = sessionsSelect.value;
  localStorage.setItem("blackbox.sessionId", sessionId);
  try {
    await refreshHistory();
    status.textContent = "Restored session · " + sessionId.slice(0, 8);
  } catch (error) { status.textContent = error.message; }
});

clearButton.addEventListener("click", () => {
  sessionId = null;
  localStorage.removeItem("blackbox.sessionId");
  sessionsSelect.value = "";
  messages.replaceChildren();
  status.textContent = "New local session · previous chats are saved";
});

async function restoreLastSession() {
  await loadSessions();
  const saved = localStorage.getItem("blackbox.sessionId");
  if (saved) {
    const option = [...sessionsSelect.options].find(item => item.value === saved);
    if (option) {
      sessionId = saved;
      sessionsSelect.value = saved;
      await refreshHistory();
      return;
    }
  }
  const first = sessionsSelect.options[1];
  if (first) {
    sessionId = first.value;
    sessionsSelect.value = sessionId;
    localStorage.setItem("blackbox.sessionId", sessionId);
    await refreshHistory();
  }
}

restoreLastSession();

form.addEventListener("submit", async event => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message) return;
  input.value = "";
  input.disabled = true;
  status.textContent = "BLACKBOX is responding…";
  const pending = document.createElement("article");
  pending.className = "message assistant";
  const label = document.createElement("strong");
  label.textContent = "BLACKBOX";
  const body = document.createElement("p");
  body.textContent = "";
  pending.append(label, body);
  messages.append(pending);
  try {
    const response = await fetch("/chat/stream", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, message })
    });
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Streaming request failed");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completed = null;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\\n\\n");
      buffer = events.pop() || "";
      for (const eventText of events) {
        const dataLine = eventText.split("\\n").find(line => line.startsWith("data: "));
        if (!dataLine) continue;
        const data = JSON.parse(dataLine.slice(6));
        if (eventText.startsWith("event: token")) body.textContent += data.token;
        if (eventText.startsWith("event: done")) completed = data;
      }
    }
    if (!completed) throw new Error("The response stream ended unexpectedly");
    sessionId = completed.sessionId;
    renderHistory(completed.history);
    await loadSessions();
    status.textContent = "Local runtime · Stream complete · Session " + sessionId.slice(0, 8);
  } catch (error) {
    pending.remove();
    status.textContent = error.message;
  } finally {
    input.disabled = false;
    input.focus();
  }
});

const imageForm = document.querySelector("#image-form");
const imagePrompt = document.querySelector("#image-prompt");
const imageStatus = document.querySelector("#image-status");
const imageResult = document.querySelector("#image-result");
imageForm.addEventListener("submit", async event => {
  event.preventDefault();
  const prompt = imagePrompt.value.trim();
  if (!prompt) return;
  const button = imageForm.querySelector("button");
  button.disabled = true;
  imageStatus.textContent = "Checking local training checkpoint…";
  imageResult.replaceChildren();
  try {
    const response = await fetch("/media/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Image generation failed");
    const image = document.createElement("img");
    image.src = data.imageUrl;
    image.alt = "BLACKBOX generated image for " + prompt;
    imageResult.append(image);
    imageStatus.textContent = data.architecture + " · " + data.width + "×" + data.height + " · class: " + data.class;
  } catch (error) {
    imageStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});


const exportKnowledgeButton = document.querySelector("#export-knowledge");
const importKnowledgeButton = document.querySelector("#import-knowledge");
const importKnowledgeFile = document.querySelector("#import-knowledge-file");
const importMode = document.querySelector("#import-mode");
const backupStatus = document.querySelector("#backup-status");

exportKnowledgeButton.addEventListener("click", async () => {
  exportKnowledgeButton.disabled = true;
  backupStatus.textContent = "Preparing knowledge backup…";
  try {
    const response = await fetch("/knowledge/export");
    if (!response.ok) throw new Error("Backup export failed");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "blackbox-knowledge-backup.json";
    link.click();
    URL.revokeObjectURL(url);
    backupStatus.textContent = "Knowledge backup exported";
  } catch (error) { backupStatus.textContent = error.message; }
  finally { exportKnowledgeButton.disabled = false; }
});

importKnowledgeButton.addEventListener("click", async () => {
  const file = importKnowledgeFile.files?.[0];
  if (!file) { backupStatus.textContent = "Choose a JSON backup file first"; return; }
  if (file.size > 9_500_000) { backupStatus.textContent = "Backup file is too large (maximum 9.5 MB)"; return; }
  if (importMode.value === "replace" && !window.confirm("Replace all current BLACKBOX knowledge with this backup?")) return;
  importKnowledgeButton.disabled = true;
  backupStatus.textContent = "Validating and restoring backup…";
  try {
    const parsed = JSON.parse(await file.text());
    const snapshot = parsed.snapshot || parsed;
    const result = await request("/knowledge/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot, mode: importMode.value })
    });
    backupStatus.textContent = "Backup restored · " + result.records + " records · " + result.relationships + " relationships · " + result.mode;
  } catch (error) { backupStatus.textContent = error.message; }
  finally { importKnowledgeButton.disabled = false; }
});


const knowledgeSearchForm = document.querySelector("#knowledge-search-form");
const knowledgeQuery = document.querySelector("#knowledge-query");
const knowledgeRecords = document.querySelector("#knowledge-records");
const knowledgeStatus = document.querySelector("#knowledge-status");

async function searchKnowledge() {
  try {
    const data = await request("/knowledge?q=" + encodeURIComponent(knowledgeQuery.value.trim()) + "&limit=100");
    knowledgeRecords.replaceChildren();
    data.records.forEach(record => {
      const card = document.createElement("article");
      card.className = "knowledge-record";
      const details = document.createElement("p");
      details.textContent = record.subject + " · " + record.predicate + " · " + record.object + "  [" + record.confidence + "]";
      const actions = document.createElement("div");
      actions.className = "message-actions";
      actions.append(actionButton("Edit", "Edit knowledge record", async () => {
        const subject = window.prompt("Subject:", record.subject);
        if (subject === null) return;
        const predicate = window.prompt("Predicate:", record.predicate);
        if (predicate === null) return;
        const object = window.prompt("Object:", record.object);
        if (object === null) return;
        const confidenceText = window.prompt("Confidence (0 to 1):", String(record.confidence));
        if (confidenceText === null) return;
        try {
          await request("/knowledge/" + encodeURIComponent(record.id), {
            method: "PATCH", headers: {"content-type":"application/json"},
            body: JSON.stringify({subject,predicate,object,confidence:Number(confidenceText)})
          });
          knowledgeStatus.textContent = "Knowledge record updated";
          await searchKnowledge();
        } catch (error) { knowledgeStatus.textContent = error.message; }
      }));
      actions.append(actionButton("Delete", "Delete knowledge record", async () => {
        if (!window.confirm("Delete this knowledge record and its connected relationships?")) return;
        try {
          const result = await request("/knowledge/" + encodeURIComponent(record.id), {method:"DELETE"});
          knowledgeStatus.textContent = "Record deleted · " + result.relationshipsDeleted + " relationships removed";
          await searchKnowledge();
        } catch (error) { knowledgeStatus.textContent = error.message; }
      }));
      card.append(details, actions);
      knowledgeRecords.append(card);
    });
    knowledgeStatus.textContent = data.count + " knowledge record(s) found";
  } catch (error) { knowledgeStatus.textContent = error.message; }
}

knowledgeSearchForm.addEventListener("submit", async event => {
  event.preventDefault();
  await searchKnowledge();
});


const bulkKnowledgeJson = document.querySelector("#bulk-knowledge-json");
const bulkKnowledgeSubmit = document.querySelector("#bulk-knowledge-submit");
const bulkKnowledgeStatus = document.querySelector("#bulk-knowledge-status");
bulkKnowledgeSubmit.addEventListener("click", async () => {
  let payload;
  try { payload = JSON.parse(bulkKnowledgeJson.value); }
  catch { bulkKnowledgeStatus.textContent = "Invalid JSON · check the input format"; return; }
  bulkKnowledgeSubmit.disabled = true;
  bulkKnowledgeStatus.textContent = "Validating records and relationships…";
  try {
    const result = await request("/knowledge/bulk", {
      method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify(payload)
    });
    bulkKnowledgeStatus.textContent = "Imported " + result.accepted + " · new " + result.newRecords +
      " · duplicates " + result.duplicates + " · relationships " + result.relationshipsCreated;
    if (knowledgeSearchForm) await searchKnowledge();
  } catch (error) { bulkKnowledgeStatus.textContent = error.message; }
  finally { bulkKnowledgeSubmit.disabled = false; }
});


const conflictsRefresh = document.querySelector("#conflicts-refresh");
const conflictsList = document.querySelector("#conflicts-list");
const conflictsStatus = document.querySelector("#conflicts-status");
async function loadConflicts() {
  conflictsRefresh.disabled = true;
  conflictsStatus.textContent = "Comparing evidence…";
  conflictsList.replaceChildren();
  try {
    const data = await request("/knowledge/conflicts");
    if (!data.conflicts.length) conflictsStatus.textContent = "No conflicting facts found";
    for (const group of data.conflicts) {
      const card = document.createElement("article");
      card.className = "knowledge-record";
      const heading = document.createElement("p");
      heading.textContent = group.subject + " · " + group.predicate + " · " + group.status;
      card.append(heading);
      for (const item of group.evidence) {
        const row = document.createElement("p");
        row.textContent = item.object + " · confidence " + item.confidence + " · " + item.independentSources + " source(s) · evidence score " + item.evidenceScore + (item.resolved ? " · selected" : "");
        const choose = actionButton("Accept this fact", "Record a human resolution while preserving alternatives", async () => {
          if (!window.confirm("Record this fact as the human-selected resolution? Other facts will be preserved.")) return;
          try {
            const result = await request("/knowledge/conflicts/resolve", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({subject:group.subject,predicate:group.predicate,recordId:item.id})});
            conflictsStatus.textContent = "Resolution recorded · " + result.selectedObject + " · alternatives preserved: " + result.alternativesPreserved;
            await loadConflicts();
          } catch (error) { conflictsStatus.textContent = error.message; }
        });
        row.append(document.createTextNode(" "), choose);
        card.append(row);
      }
      conflictsList.append(card);
    }
    if (data.conflicts.length) conflictsStatus.textContent = data.conflicts.length + " conflict group(s) found";
  } catch (error) { conflictsStatus.textContent = error.message; }
  finally { conflictsRefresh.disabled = false; }
}
conflictsRefresh.addEventListener("click", loadConflicts);
