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
  imageStatus.textContent = "Training checkpoint required. BLACKBOX is checking local generation…";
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
