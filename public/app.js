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
  status.textContent = "BLACKBOX is processing…";
  try {
    const data = await request("/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, message })
    });
    sessionId = data.sessionId;
    renderHistory(data.history);
    await loadSessions();
    status.textContent = "Local runtime · Session " + sessionId.slice(0, 8);
  } catch (error) {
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
