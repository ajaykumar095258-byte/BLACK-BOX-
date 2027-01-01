const messages = document.querySelector("#messages");
const form = document.querySelector("#chat-form");
const input = document.querySelector("#message");
const status = document.querySelector("#status");
let sessionId = null;
function addMessage(role, content) {
  const item = document.createElement("article"); item.className = "message " + role;
  const label = document.createElement("span"); label.className = "role"; label.textContent = role === "user" ? "YOU" : "BLACKBOX";
  const body = document.createElement("p"); body.textContent = content; item.append(label, body); messages.append(item); messages.scrollTop = messages.scrollHeight;
}
form.addEventListener("submit", async event => {
  event.preventDefault(); const message = input.value.trim(); if (!message) return;
  addMessage("user", message); input.value = ""; input.disabled = true; status.textContent = "BLACKBOX is processing…";
  try {
    const response = await fetch("/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId, message }) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || "Request failed");
    sessionId = data.sessionId; addMessage("assistant", data.message); status.textContent = "Local runtime · Session " + sessionId.slice(0, 8);
  } catch (error) { addMessage("assistant", "Error: " + error.message); status.textContent = "Connection issue"; }
  finally { input.disabled = false; input.focus(); }
});