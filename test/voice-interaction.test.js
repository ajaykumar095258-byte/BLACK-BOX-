import test from "node:test";
import assert from "node:assert/strict";
import { VoiceEngine } from "../src/core/voice-engine.js";
import { VoiceInteraction } from "../src/core/voice-interaction.js";

function wavBase64() {
  const data = Buffer.alloc(44 + 3200);
  data.write("RIFF", 0); data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVE", 8); data.write("fmt ", 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24); data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(3200, 40);
  return data.toString("base64");
}

test("voice engine validates audio and phrase input before execution", async () => {
  const voice = new VoiceEngine({ runner: async () => ({ stdout: "{}" }) });
  await assert.rejects(voice.enroll({ audioBase64: "not-a-wav", phrase: "hello" }), /valid WAV/);
  assert.throws(() => voice.enroll({ audioBase64: wavBase64(), phrase: "" }), /phrase/);
  await assert.rejects(voice.speak({ text: "" }), /text/);
});

test("voice engine invokes the offline Python recognizer with isolated temporary input", async () => {
  const calls = [];
  const voice = new VoiceEngine({
    storePath: "/tmp/blackbox-voice-test.json",
    runner: async (python, args) => {
      calls.push({ python, args });
      return { stdout: JSON.stringify({ matched: true, text: "hello blackbox" }) };
    }
  });
  const result = await voice.recognize({ audioBase64: wavBase64() });
  assert.equal(result.text, "hello blackbox");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args[0], "voice-model/voice_runtime.py");
  assert.equal(calls[0].args[1], "recognize");
});

test("voice planner routes image, calculation, video and ordinary conversation", () => {
  const interaction = new VoiceInteraction({
    voice: { status: () => ({}), speak: async () => ({}) },
    aiCore: { execute: async () => ({ result: {} }), engines: {} }
  });
  assert.equal(interaction.plan("Create an image of a forest").task, "image");
  assert.equal(interaction.plan("calculate 8 * 9").task, "calculate");
  assert.equal(interaction.plan("make a video of a river").task, "video");
  assert.equal(interaction.plan("Tell me about rivers").task, "chat");
  assert.deepEqual(interaction.plan("8 guna 9 kitna hota hai"), { task: "calculate", expression: "8 * 9", acknowledgement: "I am calculating that." });
  assert.equal(interaction.plan("tasveer banao ek jungle").task, "image");
  assert.equal(interaction.plan("video banao samundar").task, "video");
});

test("voice turn executes through unified core and returns spoken response", async () => {
  const calls = [];
  const interaction = new VoiceInteraction({
    voice: { status: () => ({}), speak: async ({ text }) => ({ audioBase64: "d2F2", text }) },
    aiCore: {
      engines: { chat: {} },
      execute: async input => {
        calls.push(input);
        return { task: "calculate", result: { value: 72 } };
      }
    }
  });
  const result = await interaction.processTranscript({ transcript: "calculate 8 * 9", sessionId: "voice-1" });
  assert.equal(calls[0].task, "calculate");
  assert.equal(result.responseText, "The result is 72.");
  assert.equal(result.speech.text, "The result is 72.");
  assert.equal(result.state, "idle");
});

test("voice status reports voice-first interaction and recognition limitations", () => {
  const interaction = new VoiceInteraction({
    voice: { status: () => ({ unrestrictedSpeechToText: false }) },
    aiCore: { execute: async () => ({}), engines: {} }
  });
  assert.equal(interaction.status().interaction, "voice-first");
  assert.equal(interaction.status().recognition.unrestrictedSpeechToText, false);
});

test("voice interaction gives spoken honest response when image training is unavailable", async () => {
  let executed = false;
  const interaction = new VoiceInteraction({
    voice: { status: () => ({}), speak: async ({ text }) => ({ text, audioBase64: "d2F2" }) },
    aiCore: {
      engines: {
        media: { capabilities: () => ({ image: { available: false } }) },
        chat: {}
      },
      execute: async () => { executed = true; return { result: {} }; }
    }
  });
  const result = await interaction.processTranscript({ transcript: "Create an image of a forest" });
  assert.equal(executed, false);
  assert.match(result.responseText, /training checkpoint/);
  assert.equal(result.speech.text, result.responseText);
});

test("voice interaction speaks an unrecognized phrase fallback", async () => {
  const spoken = [];
  const interaction = new VoiceInteraction({
    voice: {
      recognize: async () => ({ matched: false, text: "", reason: "no enrolled phrase" }),
      speak: async ({ text }) => { spoken.push(text); return { generated: true, audioBase64: "dGVzdA==" }; },
      status: () => ({})
    },
    aiCore: { execute: async () => { throw new Error("must not execute"); }, engines: {} }
  });
  const result = await interaction.processAudio({ audioBase64: "audio" });
  assert.equal(result.recognized, false);
  assert.match(result.responseText, /did not recognize/i);
  assert.equal(result.speech.generated, true);
  assert.equal(spoken.length, 1);
});

test("voice interaction keeps a completed result when synthesis fails", async () => {
  const interaction = new VoiceInteraction({
    voice: { speak: async () => { throw new Error("synthesizer unavailable"); }, status: () => ({}) },
    aiCore: {
      engines: { chat: {}, media: { capabilities: () => ({ image: { available: true } }) } },
      execute: async () => ({ result: { value: 72 } })
    }
  });
  const result = await interaction.processTranscript({ transcript: "calculate 8 * 9" });
  assert.equal(result.responseText, "The result is 72.");
  assert.equal(result.speech.generated, false);
  assert.match(result.speech.error, /unavailable/);
});
